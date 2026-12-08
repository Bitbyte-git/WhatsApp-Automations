import random
import re
from django.core.cache import cache
from apps.chatbot.models import EmployeeAttendance, EmployeePayroll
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

    if cmd in ('hr_menu', 'menu', 'main menu') or 'main menu' in cmd:
        return {
            'text': f"🏠 *Main Menu — {emp_name} ({emp_id})*\n\nChoose a service 👇",
            'buttons': [
                {'id': 'hr_payroll', 'title': '💰 Payroll'},
                {'id': 'hr_attendance', 'title': '📅 Attendance'},
            ],
        }

    last_key = f"hr_last_{client.id}_{phone}"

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

    # Level 3: Payroll Summary + PDF Download button
    if cmd in ('hr_payroll', 'payroll', 'salary', 'payslip') or 'payroll' in cmd:
        cache.set(last_key, 'payroll', timeout=600)
        if not payrolls:
            return {'text': f"No payroll records found for *{emp_name}* ({emp_id})."}
        lines = [f"💰 *4-Month Payroll Summary — {emp_name} ({emp_id})*\n"]
        for p in payrolls[:4]:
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
                {'id': f'hr_payroll_pdf_{payrolls[-1].month}', 'title': f'📄 {payrolls[-1].month} PDF'},
                {'id': 'hr_menu', 'title': '🏠 Main Menu'},
            ],
        }

    # Level 3b: Attendance Summary + PDF Download button
    if cmd in ('hr_attendance', 'attendance') or 'attendance' in cmd:
        cache.set(last_key, 'attendance', timeout=600)
        if not attendances:
            return {'text': f"No attendance records found for *{emp_name}* ({emp_id})."}
        lines = [f"📅 *4-Month Attendance Summary — {emp_name} ({emp_id})*\n"]
        for a in attendances[:4]:
            lines.append(
                f"📆 *{a.month}*\n"
                f"• Present: *{a.present_days}/{a.total_working_days}* ({a.attendance_percentage}%)\n"
                f"• Absent: {a.absent_days} | Leave: {a.leave_days} | Late: {a.late_marks} | OT: {a.overtime_hours}h\n"
            )
        return {
            'text': "\n".join(lines),
            'buttons': [
                {'id': 'hr_attendance_pdf_all', 'title': '📄 All Months PDF'},
                {'id': f'hr_attendance_pdf_{attendances[-1].month}', 'title': f'📄 {attendances[-1].month} PDF'},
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
