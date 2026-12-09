import random
import re
from django.core.cache import cache
from apps.chatbot.models import EmployeeAttendance, EmployeePayroll, LeaveRequest
from apps.chatbot.pdf_generator import generate_attendance_pdf, generate_payroll_pdf


def _normalize_phone(phone):
    digits = re.sub(r'\D', '', str(phone or ''))
    return digits[-10:] if len(digits) >= 10 else digits


def _is_greeting(text):
    return bool(re.match(r'^(h+i+|h+e+l+o+|h+e+y+)$', (text or '').strip().lower()))


def _upload_pdf_to_cloudinary(pdf_bytes, filename):
    try:
        from apps.media_library.views import _upload_to_cloudinary
        res = _upload_to_cloudinary(pdf_bytes, filename, resource_type='raw')
        return res.get('secure_url') or res.get('url')
    except Exception:
        return None


def _parse_month_ym(month_str):
    """Parses 'Aug-2026' or '082026' into (year, month) tuple for sorting/filtering."""
    from datetime import datetime
    s = (month_str or '').strip()
    for fmt in ('%b-%Y', '%B-%Y', '%m%Y', '%m-%Y'):
        try:
            dt = datetime.strptime(s, fmt)
            return (dt.year, dt.month)
        except ValueError:
            continue
    return (0, 0)


def handle_hr_chatbot_message(client, sender_phone, message_text):
    """
    SBI-style 5-level WhatsApp Payroll & Attendance Chatbot with OTP verification
    and password-protected PDF generation.
    """
    phone = _normalize_phone(sender_phone)
    if not phone or not client:
        return None

    payrolls = list(EmployeePayroll.objects.filter(client=client, phone_number__endswith=phone))
    attendances = list(EmployeeAttendance.objects.filter(client=client, phone_number__endswith=phone))
    if not payrolls and not attendances:
        payrolls = list(EmployeePayroll.objects.filter(phone_number__endswith=phone))
        attendances = list(EmployeeAttendance.objects.filter(phone_number__endswith=phone))

    raw_text = (message_text or '').strip()
    cmd = raw_text.lower()

    # Unregistered number: only intercept if they explicitly tap "BB Employees"
    if not payrolls and not attendances:
        if 'bb employees' in cmd or 'employees' in cmd:
            return {
                'text': (
                    "🔒 Sorry! *BB Employees* is only for registered Bit Byte Technologies staff.\n\n"
                    "Please type *\"Hi\"* to return to the Main Menu."
                )
            }
        return None

    emp_name = (payrolls[0].employee_name if payrolls else attendances[0].employee_name).upper()
    emp_id = payrolls[0].employee_id if payrolls else attendances[0].employee_id
    otp_key = f"hr_otp_{client.id}_{phone}"
    auth_key = f"hr_auth_{client.id}_{phone}"

    # Level 1: Tapping "BB Employees" -> If already verified, go straight to Menu; else send 4-digit OTP
    if 'bb employees' in cmd or cmd == 'employees':
        if cache.get(auth_key):
            return {
                'text': f"👋 Welcome back *{emp_name}* ({emp_id})!\n\nExplore our Services 👇",
                'buttons': [
                    {'id': 'hr_payroll', 'title': '💰 Payroll'},
                    {'id': 'hr_attendance', 'title': '📅 Attendance'},
                    {'id': 'hr_leave', 'title': '📝 Apply Leave'},
                ],
            }
        otp = str(random.randint(1000, 9999))
        cache.set(otp_key, otp, timeout=300)
        return {
            'text': (
                f"Good Day *{emp_name}* 💚 !\n\n"
                f"Welcome to *Bit Byte Technologies* WhatsApp Payroll & Attendance 🙏\n"
                f"Employee ID: `{emp_id}`\n\n"
                f"🔐 *Security Verification:*\n"
                f"Please reply with this 4-digit OTP to continue: *{otp}*"
            )
        }

    # Level 2: OTP Verification -> Main Menu
    saved_otp = cache.get(otp_key)
    if saved_otp and raw_text == saved_otp:
        cache.delete(otp_key)
        cache.set(auth_key, True, timeout=60 * 60 * 24 * 30)
        return {
            'text': (
                f"✅ Verified! Welcome *{emp_name}* ({emp_id}).\n\n"
                f"Explore our Services 👇"
            ),
            'buttons': [
                {'id': 'hr_payroll', 'title': '💰 Payroll'},
                {'id': 'hr_attendance', 'title': '📅 Attendance'},
                {'id': 'hr_leave', 'title': '📝 Apply Leave'},
            ],
        }

    # Require OTP verification only when accessing Payroll / Attendance;
    # let all other service menu taps ("Web Applications", "Hi", etc.) pass through!
    if not cache.get(auth_key):
        is_hr_action = (
            cmd in ('hr_payroll', 'hr_attendance', 'hr_menu', 'payroll', 'attendance', 'salary', 'payslip')
            or cmd.startswith('hr_payroll_pdf')
            or cmd.startswith('hr_attendance_pdf')
            or 'payroll' in cmd
            or 'attendance' in cmd
        )
        if not is_hr_action:
            return None
        return {
            'text': (
                "🔒 Please verify your identity first.\n\n"
                "Tap *BB Employees* from the menu (or type *\"Hi\"* for Main Menu) to receive a 4-digit OTP."
            )
        }

    leave_key = f"hr_leave_{client.id}_{phone}"
    leave_state = cache.get(leave_key)
    if leave_state and not _is_greeting(cmd):
        step = leave_state.get('step')
        if step == 'from_date':
            leave_state['from_date'] = raw_text
            leave_state['step'] = 'to_date'
            cache.set(leave_key, leave_state, timeout=300)
            return {'text': "📅 Enter *To Date* (e.g. `13-Dec-2026`):"}
        if step == 'to_date':
            leave_state['to_date'] = raw_text
            leave_state['step'] = 'reason'
            cache.set(leave_key, leave_state, timeout=300)
            return {'text': "✍️ Enter *Reason* for leave:"}
        if step == 'reason':
            LeaveRequest.objects.create(
                client=client,
                employee_id=emp_id,
                employee_name=emp_name,
                phone_number=phone,
                leave_type=leave_state.get('leave_type', 'CASUAL'),
                from_date=leave_state.get('from_date', ''),
                to_date=leave_state.get('to_date', ''),
                reason=raw_text,
                status='PENDING',
            )
            cache.delete(leave_key)
            return {
                'text': (
                    f"✅ *Leave Request Submitted!*\n\n"
                    f"• Employee: *{emp_name}* ({emp_id})\n"
                    f"• Type: *{leave_state.get('leave_label', 'Casual Leave')}*\n"
                    f"• Dates: *{leave_state.get('from_date')}* to *{leave_state.get('to_date')}*\n"
                    f"• Status: *PENDING* (Admin will review shortly)."
                ),
                'buttons': [
                    {'id': 'hr_menu', 'title': '🏠 Main Menu'},
                ],
            }

    if cmd in ('hr_leave', 'apply leave') or 'apply leave' in cmd:
        return {
            'text': f"📝 *Apply Leave — {emp_name} ({emp_id})*\n\nSelect Leave Type 👇",
            'list_button': 'Select Leave Type',
            'list_rows': [
                {'id': 'leave_casual', 'title': 'Casual Leave', 'description': 'Personal / planned leave'},
                {'id': 'leave_sick', 'title': 'Sick Leave', 'description': 'Medical / health leave'},
                {'id': 'leave_lop', 'title': 'Loss of Pay (LOP)', 'description': 'Unpaid leave'},
                {'id': 'leave_maternity', 'title': 'Maternity Leave', 'description': '90 days maternity leave'},
                {'id': 'leave_paternity', 'title': 'Paternity Leave', 'description': '10 working days (excl. Sat/Sun)'},
            ],
        }

    if cmd in ('leave_casual', 'casual leave', 'leave_sick', 'sick leave', 'leave_lop', 'lop', 'loss of pay (lop)', 'leave_maternity', 'maternity leave', 'leave_paternity', 'paternity leave'):
        if 'sick' in cmd:
            lt_code, lt_label = 'SICK', 'Sick Leave'
        elif 'lop' in cmd or 'loss of pay' in cmd:
            lt_code, lt_label = 'LOP', 'Loss of Pay (LOP)'
        elif 'maternity' in cmd:
            lt_code, lt_label = 'MATERNITY', 'Maternity Leave (90 Days)'
        elif 'paternity' in cmd:
            lt_code, lt_label = 'PATERNITY', 'Paternity Leave (10 Working Days, excl. Sat/Sun)'
        else:
            lt_code, lt_label = 'CASUAL', 'Casual Leave'
        cache.set(leave_key, {'step': 'from_date', 'leave_type': lt_code, 'leave_label': lt_label}, timeout=300)
        return {'text': f"📝 *{lt_label}* selected.\n\n📅 Enter *From Date* (e.g. `12-Dec-2026`):"}

    if cmd in ('hr_menu', 'menu', 'main menu') or 'main menu' in cmd:
        return {
            'text': f"🏠 *Main Menu — {emp_name} ({emp_id})*\n\nChoose a service 👇",
            'buttons': [
                {'id': 'hr_payroll', 'title': '💰 Payroll'},
                {'id': 'hr_attendance', 'title': '📅 Attendance'},
                {'id': 'hr_leave', 'title': '📝 Apply Leave'},
            ],
        }

    last_key = f"hr_last_{client.id}_{phone}"
    custom_key = f"hr_custom_{client.id}_{phone}"

    # Handle Custom Month Range (MMYYYY) state
    custom_state = cache.get(custom_key)
    if custom_state and re.match(r'^\d{6}$', raw_text):
        ym = _parse_month_ym(raw_text)
        if ym == (0, 0):
            return {'text': "❌ Invalid format. Please enter month in *MMYYYY* format (e.g. `082026`)."}
        if custom_state.get('step') == 'start':
            cache.set(custom_key, {'step': 'end', 'type': custom_state['type'], 'start': ym, 'start_str': raw_text}, timeout=300)
            return {'text': "📅 Enter the *End Month* in *MMYYYY* format (e.g. `112026`):"}
        if custom_state.get('step') == 'end':
            start_ym = custom_state['start']
            end_ym = ym
            if end_ym < start_ym:
                start_ym, end_ym = end_ym, start_ym
            req_type = custom_state['type']
            cache.delete(custom_key)
            if req_type == 'attendance':
                filtered = [a for a in attendances if start_ym <= _parse_month_ym(a.month) <= end_ym]
                if not filtered:
                    return {'text': f"No attendance records found between {custom_state['start_str']} and {raw_text}."}
                pdf_bytes = generate_attendance_pdf(emp_name, emp_id, phone, filtered)
                return {
                    'pdf_bytes': pdf_bytes,
                    'filename': f"{emp_id}_Attendance_{custom_state['start_str']}_{raw_text}.pdf",
                    'caption': f"📄 *{emp_name} ({emp_id}) — Attendance ({custom_state['start_str']} to {raw_text})*\n🔒 Password: Your 10-digit registered mobile number.",
                    'text': f"📄 Attendance PDF sent!",
                }
            filtered = [p for p in payrolls if start_ym <= _parse_month_ym(p.month) <= end_ym]
            if not filtered:
                return {'text': f"No payroll records found between {custom_state['start_str']} and {raw_text}."}
            pdf_bytes = generate_payroll_pdf(emp_name, emp_id, phone, filtered)
            return {
                'pdf_bytes': pdf_bytes,
                'filename': f"{emp_id}_Payslip_{custom_state['start_str']}_{raw_text}.pdf",
                'caption': f"📄 *{emp_name} ({emp_id}) — Payslip ({custom_state['start_str']} to {raw_text})*\n🔒 Password: Your 10-digit registered mobile number.",
                'text': f"📄 Payslip PDF sent!",
            }

    # Level 4: Password-Protected PDF Generation (All Months or Specific Month)
    is_pdf_req = cmd.startswith('hr_payroll_pdf') or cmd.startswith('hr_attendance_pdf') or ('pdf' in cmd)
    if is_pdf_req:
        is_att_pdf = cmd.startswith('hr_attendance_pdf') or ('attendance' in cmd) or (cache.get(last_key) == 'attendance' and 'payroll' not in cmd and 'payslip' not in cmd)
        if is_att_pdf:
            if not attendances:
                return {'text': f"No attendance records found for *{emp_name}* ({emp_id})."}
            selected = attendances
            label = "4Months"
            for a in attendances:
                if a.month.lower() in cmd:
                    selected = [a]
                    label = a.month
                    break
            pdf_bytes = generate_attendance_pdf(emp_name, emp_id, phone, selected)
            filename = f"{emp_id}_Attendance_{label}.pdf"
            return {
                'pdf_bytes': pdf_bytes,
                'filename': filename,
                'caption': f"📄 *{emp_name} ({emp_id}) — Attendance ({label})*\n🔒 Password: Your 10-digit registered mobile number.",
                'text': f"📄 Attendance PDF ({label}) sent! 🔒 Password: Your 10-digit mobile number.",
            }
        else:
            if not payrolls:
                return {'text': f"No payroll records found for *{emp_name}* ({emp_id})."}
            selected = payrolls
            label = "4Months"
            for p in payrolls:
                if p.month.lower() in cmd:
                    selected = [p]
                    label = p.month
                    break
            pdf_bytes = generate_payroll_pdf(emp_name, emp_id, phone, selected)
            filename = f"{emp_id}_Payslip_{label}.pdf"
            return {
                'pdf_bytes': pdf_bytes,
                'filename': filename,
                'caption': f"📄 *{emp_name} ({emp_id}) — Payslip ({label})*\n🔒 Password: Your 10-digit registered mobile number.",
                'text': f"📄 Payslip PDF ({label}) sent! 🔒 Password: Your 10-digit mobile number.",
            }

    # Level 3: Payroll / Attendance -> SBI-Style Duration Selector
    if cmd in ('hr_payroll', 'payroll', 'salary', 'payslip') or ('payroll' in cmd and 'dur_' not in cmd and 'pdf' not in cmd):
        cache.set(last_key, 'payroll', timeout=600)
        return {
            'text': f"💰 *Payroll Statement — {emp_name} ({emp_id})*\n\nFor what period is the statement required? 👇",
            'list_button': 'Select Duration',
            'list_rows': [
                {'id': 'dur_current', 'title': 'Current Month', 'description': 'Latest month salary'},
                {'id': 'dur_prev', 'title': 'Previous Month', 'description': 'Prior month salary'},
                {'id': 'dur_3m', 'title': 'Previous 3 Months', 'description': 'Last 3 months summary'},
                {'id': 'dur_all', 'title': 'Recent 4 Months', 'description': 'Last 4 months + Full PDF'},
                {'id': 'dur_custom', 'title': 'Custom Month Range', 'description': 'Enter MMYYYY start & end'},
            ],
        }

    if cmd in ('hr_attendance', 'attendance') or ('attendance' in cmd and 'dur_' not in cmd and 'pdf' not in cmd):
        cache.set(last_key, 'attendance', timeout=600)
        return {
            'text': f"📅 *Attendance Report — {emp_name} ({emp_id})*\n\nFor what period is the report required? 👇",
            'list_button': 'Select Duration',
            'list_rows': [
                {'id': 'dur_current', 'title': 'Current Month', 'description': 'Latest month attendance'},
                {'id': 'dur_prev', 'title': 'Previous Month', 'description': 'Prior month attendance'},
                {'id': 'dur_3m', 'title': 'Previous 3 Months', 'description': 'Last 3 months summary'},
                {'id': 'dur_all', 'title': 'Recent 4 Months', 'description': 'Last 4 months + Full PDF'},
                {'id': 'dur_custom', 'title': 'Custom Month Range', 'description': 'Enter MMYYYY start & end'},
            ],
        }

    # Handle Duration Selection
    if cmd in ('dur_custom', 'custom month range'):
        req_type = cache.get(last_key) or 'payroll'
        cache.set(custom_key, {'step': 'start', 'type': req_type}, timeout=300)
        return {'text': "📅 Enter the *Start Month* in *MMYYYY* format (e.g. `082026`):"}

    if cmd in ('dur_current', 'current month', 'dur_prev', 'previous month', 'dur_3m', 'previous 3 months', 'dur_all', 'recent 4 months'):
        req_type = cache.get(last_key) or 'payroll'
        items = attendances if req_type == 'attendance' else payrolls
        if not items:
            return {'text': f"No {req_type} records found for *{emp_name}* ({emp_id})."}
        sorted_items = sorted(items, key=lambda x: _parse_month_ym(x.month), reverse=True)
        if cmd in ('dur_current', 'current month'):
            chosen = sorted_items[:1]
        elif cmd in ('dur_prev', 'previous month'):
            chosen = sorted_items[1:2] or sorted_items[:1]
        elif cmd in ('dur_3m', 'previous 3 months'):
            chosen = sorted_items[:3]
        else:
            chosen = sorted_items[:4]

        if req_type == 'attendance':
            lines = [f"📅 *Attendance ({len(chosen)} Month{'s' if len(chosen) > 1 else ''}) — {emp_name} ({emp_id})*\n"]
            for a in chosen:
                lines.append(
                    f"📆 *{a.month}*\n"
                    f"• Present: *{a.present_days}/{a.total_working_days}* ({a.attendance_percentage}%)\n"
                    f"• Absent: {a.absent_days} | Leave: {a.leave_days} | Late: {a.late_marks} | OT: {a.overtime_hours}h\n"
                )
            return {
                'text': "\n".join(lines),
                'buttons': [
                    {'id': 'hr_attendance_pdf_all', 'title': '📄 All Months PDF'},
                    {'id': f'hr_attendance_pdf_{chosen[0].month}', 'title': f'📄 {chosen[0].month} PDF'},
                    {'id': 'hr_menu', 'title': '🏠 Main Menu'},
                ],
            }
        lines = [f"💰 *Payroll ({len(chosen)} Month{'s' if len(chosen) > 1 else ''}) — {emp_name} ({emp_id})*\n"]
        for p in chosen:
            lines.append(
                f"📆 *{p.month}*\n"
                f"• Gross: ₹{p.gross_salary:,.2f} | Net: *₹{p.net_salary:,.2f}*\n"
                f"• PF: ₹{p.pf_deduction:,.2f} | TDS: ₹{p.tds:,.2f} | LOP: ₹{p.loss_of_pay:,.2f}\n"
                f"• Status: {p.payment_status} ({p.payment_date})\n"
            )
        return {
            'text': "\n".join(lines),
            'buttons': [
                {'id': 'hr_payroll_pdf_all', 'title': '📄 All Months PDF'},
                {'id': f'hr_payroll_pdf_{chosen[0].month}', 'title': f'📄 {chosen[0].month} PDF'},
                {'id': 'hr_menu', 'title': '🏠 Main Menu'},
            ],
        }

    return {
        'text': (
            "Sorry! We couldn't recognize your input. 😔\n\n"
            "Please type *\"Hi\"* to access the main menu."
        ),
        'buttons': [
            {'id': 'hr_menu', 'title': '🏠 Main Menu'},
        ],
    }
