from decimal import Decimal, InvalidOperation
import re

from rest_framework import permissions, status
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.chatbot.models import EmployeeAttendance, EmployeePayroll, LeaveRequest, ParcelLoad, ProductInquiry
from apps.clients.models import Client


def _resolve_client(request):
    client = getattr(request.user, 'client', None)
    if client:
        return client
    tenant_id = request.headers.get('X-Tenant-ID')
    if tenant_id:
        c = Client.objects.filter(id=tenant_id).first()
        if c:
            return c
    if getattr(request.user, 'is_superuser', False) or getattr(request.user, 'role', '') in ('SUPERADMIN', 'ADMIN'):
        return Client.objects.filter(status='ACTIVE').order_by('id').first() or Client.objects.order_by('id').first()
    return None


def _to_decimal(val, default='0'):
    if val is None or val == '' or val == '-':
        return Decimal(default)
    try:
        cleaned = str(val).replace(',', '').replace('%', '').replace('*', '').strip()
        return Decimal(cleaned) if cleaned else Decimal(default)
    except (InvalidOperation, ValueError):
        return Decimal(default)


def _to_int(val, default=0):
    try:
        return int(float(str(val).strip())) if val not in (None, '', '-') else default
    except (ValueError, TypeError):
        return default


def _normalize_phone(val):
    digits = re.sub(r'\D', '', str(val or ''))
    return digits[-10:] if len(digits) >= 10 else digits


class HRDataUploadView(APIView):
    """
    Uploads Payroll or Attendance Excel (.xlsx) and stores records per client.
    """
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        try:
            return self._handle_post(request)
        except Exception as exc:
            return Response({'error': f'Server error: {exc}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def _handle_post(self, request):
        client = _resolve_client(request)
        if not client:
            return Response({'error': 'No client workspace linked to this user.'}, status=status.HTTP_400_BAD_REQUEST)

        file_obj = request.FILES.get('file')
        data_type = (request.data.get('data_type') or '').strip().lower()
        if not file_obj:
            return Response({'error': 'Please upload an Excel (.xlsx) file.'}, status=status.HTTP_400_BAD_REQUEST)
        if data_type not in ('payroll', 'attendance'):
            return Response({'error': 'data_type must be "payroll" or "attendance".'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            import openpyxl
            wb = openpyxl.load_workbook(file_obj, data_only=True)
            ws = wb.active
        except Exception as exc:
            return Response({'error': f'Invalid Excel file: {exc}'}, status=status.HTTP_400_BAD_REQUEST)

        rows = list(ws.iter_rows(values_only=True))
        header_idx = None
        for idx, row in enumerate(rows[:10]):
            if row and any(str(c or '').strip().lower() == 'employee_id' for c in row):
                header_idx = idx
                break

        if header_idx is None:
            return Response(
                {'error': 'Could not find "Employee_ID" header row in the uploaded Excel.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        headers = [str(c or '').strip() for c in rows[header_idx]]
        col_map = {h: i for i, h in enumerate(headers) if h}
        imported = 0

        for row in rows[header_idx + 1:]:
            if not row:
                continue
            emp_id = str(row[col_map.get('Employee_ID', 0)] or '').strip()
            if not emp_id or emp_id.lower() == 'employee_id':
                continue

            def get_val(name, fallback=None):
                i = col_map.get(name)
                return row[i] if i is not None and i < len(row) else fallback

            emp_name = str(get_val('Employee_Name', '') or '').strip()
            phone = _normalize_phone(get_val('Phone_Number', ''))
            dept = str(get_val('Department', '') or '').strip()
            month = str(get_val('Month', '') or '').strip()
            if not month:
                continue

            if data_type == 'payroll':
                EmployeePayroll.objects.update_or_create(
                    client=client,
                    employee_id=emp_id,
                    month=month,
                    defaults={
                        'employee_name': emp_name,
                        'phone_number': phone,
                        'department': dept,
                        'designation': str(get_val('Designation', '') or '').strip(),
                        'basic_salary': _to_decimal(get_val('Basic_Salary')),
                        'hra': _to_decimal(get_val('HRA')),
                        'allowances': _to_decimal(get_val('Allowances')),
                        'gross_salary': _to_decimal(get_val('Gross_Salary')),
                        'pf_deduction': _to_decimal(get_val('PF_Deduction')),
                        'esi_deduction': _to_decimal(get_val('ESI_Deduction')),
                        'tds': _to_decimal(get_val('TDS')),
                        'loss_of_pay': _to_decimal(get_val('Loss_Of_Pay')),
                        'net_salary': _to_decimal(get_val('Net_Salary')),
                        'payment_status': str(get_val('Payment_Status', 'Paid') or 'Paid').strip(),
                        'payment_date': str(get_val('Payment_Date', '') or '').strip(),
                    },
                )
            else:
                EmployeeAttendance.objects.update_or_create(
                    client=client,
                    employee_id=emp_id,
                    month=month,
                    defaults={
                        'employee_name': emp_name,
                        'phone_number': phone,
                        'department': dept,
                        'total_working_days': _to_int(get_val('Total_Working_Days')),
                        'present_days': _to_int(get_val('Present_Days')),
                        'absent_days': _to_int(get_val('Absent_Days')),
                        'leave_days': _to_int(get_val('Leave_Days')),
                        'late_marks': _to_int(get_val('Late_Marks')),
                        'overtime_hours': _to_decimal(get_val('Overtime_Hours')),
                        'attendance_percentage': _to_decimal(get_val('Attendance_Percentage')),
                    },
                )
            imported += 1

        return Response(
            {
                'success': True,
                'data_type': data_type,
                'imported_count': imported,
                'message': f'Successfully imported {imported} {data_type} records.',
            },
            status=status.HTTP_200_OK,
        )


class HRDataSummaryView(APIView):
    """Returns counts of uploaded Payroll & Attendance records for the current client."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        client = _resolve_client(request)
        if not client:
            return Response({'payroll_count': 0, 'attendance_count': 0})
        return Response(
            {
                'payroll_count': EmployeePayroll.objects.filter(client=client).count(),
                'attendance_count': EmployeeAttendance.objects.filter(client=client).count(),
            }
        )


def _serialize_payroll(p):
    return {
        'id': p.id,
        'employee_id': p.employee_id,
        'employee_name': p.employee_name,
        'phone_number': p.phone_number,
        'department': p.department,
        'designation': p.designation,
        'month': p.month,
        'basic_salary': str(p.basic_salary),
        'hra': str(p.hra),
        'allowances': str(p.allowances),
        'gross_salary': str(p.gross_salary),
        'pf_deduction': str(p.pf_deduction),
        'esi_deduction': str(p.esi_deduction),
        'tds': str(p.tds),
        'loss_of_pay': str(p.loss_of_pay),
        'net_salary': str(p.net_salary),
        'payment_status': p.payment_status,
        'payment_date': p.payment_date,
    }


def _serialize_attendance(a):
    return {
        'id': a.id,
        'employee_id': a.employee_id,
        'employee_name': a.employee_name,
        'phone_number': a.phone_number,
        'department': a.department,
        'month': a.month,
        'total_working_days': a.total_working_days,
        'present_days': a.present_days,
        'absent_days': a.absent_days,
        'leave_days': a.leave_days,
        'late_marks': a.late_marks,
        'overtime_hours': str(a.overtime_hours),
        'attendance_percentage': str(a.attendance_percentage),
    }


class HRRecordListCreateView(APIView):
    """List or manually create Payroll / Attendance records."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            client = _resolve_client(request)
            if not client:
                return Response({'results': []})
            data_type = (request.query_params.get('data_type') or 'payroll').lower()
            if data_type == 'attendance':
                qs = EmployeeAttendance.objects.filter(client=client).order_by('employee_id', '-created_at')
                return Response({'results': [_serialize_attendance(a) for a in qs]})
            qs = EmployeePayroll.objects.filter(client=client).order_by('employee_id', '-created_at')
            return Response({'results': [_serialize_payroll(p) for p in qs]})
        except Exception as exc:
            return Response({'error': f'Server error: {exc}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def post(self, request):
        try:
            return self._handle_post(request)
        except Exception as exc:
            return Response({'error': f'Server error: {exc}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def _handle_post(self, request):
        client = _resolve_client(request)
        if not client:
            return Response({'error': 'No client workspace linked.'}, status=status.HTTP_400_BAD_REQUEST)
        data = request.data
        data_type = (data.get('data_type') or 'payroll').lower()
        emp_id = str(data.get('employee_id') or '').strip()
        month = str(data.get('month') or '').strip()
        if not emp_id or not month:
            return Response({'error': 'employee_id and month are required.'}, status=status.HTTP_400_BAD_REQUEST)

        if data_type == 'attendance':
            obj, _ = EmployeeAttendance.objects.update_or_create(
                client=client,
                employee_id=emp_id,
                month=month,
                defaults={
                    'employee_name': str(data.get('employee_name') or '').strip(),
                    'phone_number': _normalize_phone(data.get('phone_number')),
                    'department': str(data.get('department') or '').strip(),
                    'total_working_days': _to_int(data.get('total_working_days')),
                    'present_days': _to_int(data.get('present_days')),
                    'absent_days': _to_int(data.get('absent_days')),
                    'leave_days': _to_int(data.get('leave_days')),
                    'late_marks': _to_int(data.get('late_marks')),
                    'overtime_hours': _to_decimal(data.get('overtime_hours')),
                    'attendance_percentage': _to_decimal(data.get('attendance_percentage')),
                },
            )
            return Response(_serialize_attendance(obj), status=status.HTTP_201_CREATED)

        obj, _ = EmployeePayroll.objects.update_or_create(
            client=client,
            employee_id=emp_id,
            month=month,
            defaults={
                'employee_name': str(data.get('employee_name') or '').strip(),
                'phone_number': _normalize_phone(data.get('phone_number')),
                'department': str(data.get('department') or '').strip(),
                'designation': str(data.get('designation') or '').strip(),
                'basic_salary': _to_decimal(data.get('basic_salary')),
                'hra': _to_decimal(data.get('hra')),
                'allowances': _to_decimal(data.get('allowances')),
                'gross_salary': _to_decimal(data.get('gross_salary')),
                'pf_deduction': _to_decimal(data.get('pf_deduction')),
                'esi_deduction': _to_decimal(data.get('esi_deduction')),
                'tds': _to_decimal(data.get('tds')),
                'loss_of_pay': _to_decimal(data.get('loss_of_pay')),
                'net_salary': _to_decimal(data.get('net_salary')),
                'payment_status': str(data.get('payment_status') or 'Paid').strip(),
                'payment_date': str(data.get('payment_date') or '').strip(),
            },
        )
        return Response(_serialize_payroll(obj), status=status.HTTP_201_CREATED)


class HRRecordDetailView(APIView):
    """Update or delete a single Payroll / Attendance record."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        client = _resolve_client(request)
        data = request.data
        data_type = (data.get('data_type') or request.query_params.get('data_type') or 'payroll').lower()
        if data_type == 'attendance':
            obj = EmployeeAttendance.objects.filter(id=pk, client=client).first()
            if not obj:
                return Response({'error': 'Record not found.'}, status=status.HTTP_404_NOT_FOUND)
            for f in ('employee_id', 'employee_name', 'department', 'month'):
                if f in data:
                    setattr(obj, f, str(data[f] or '').strip())
            if 'phone_number' in data:
                obj.phone_number = _normalize_phone(data['phone_number'])
            for f in ('total_working_days', 'present_days', 'absent_days', 'leave_days', 'late_marks'):
                if f in data:
                    setattr(obj, f, _to_int(data[f]))
            for f in ('overtime_hours', 'attendance_percentage'):
                if f in data:
                    setattr(obj, f, _to_decimal(data[f]))
            obj.save()
            return Response(_serialize_attendance(obj))

        obj = EmployeePayroll.objects.filter(id=pk, client=client).first()
        if not obj:
            return Response({'error': 'Record not found.'}, status=status.HTTP_404_NOT_FOUND)
        for f in ('employee_id', 'employee_name', 'department', 'designation', 'month', 'payment_status', 'payment_date'):
            if f in data:
                setattr(obj, f, str(data[f] or '').strip())
        if 'phone_number' in data:
            obj.phone_number = _normalize_phone(data['phone_number'])
        for f in ('basic_salary', 'hra', 'allowances', 'gross_salary', 'pf_deduction', 'esi_deduction', 'tds', 'loss_of_pay', 'net_salary'):
            if f in data:
                setattr(obj, f, _to_decimal(data[f]))
        obj.save()
        return Response(_serialize_payroll(obj))

    def delete(self, request, pk):
        client = _resolve_client(request)
        data_type = (request.query_params.get('data_type') or 'payroll').lower()
        model = EmployeeAttendance if data_type == 'attendance' else EmployeePayroll
        deleted, _ = model.objects.filter(id=pk, client=client).delete()
        if not deleted:
            return Response({'error': 'Record not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'success': True})


def _serialize_leave(lr):
    return {
        'id': lr.id,
        'employee_id': lr.employee_id,
        'employee_name': lr.employee_name,
        'phone_number': lr.phone_number,
        'leave_type': lr.leave_type,
        'from_date': lr.from_date,
        'to_date': lr.to_date,
        'reason': lr.reason,
        'status': lr.status,
        'admin_remark': lr.admin_remark,
        'created_at': lr.created_at.strftime('%d-%b-%Y %I:%M %p') if lr.created_at else '',
    }


class LeaveRequestListView(APIView):
    """Lists all WhatsApp leave requests for the current client."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            client = _resolve_client(request)
            if not client:
                return Response({'results': []})
            if getattr(request.user, 'is_superuser', False) or getattr(request.user, 'role', '') in ('SUPERADMIN', 'ADMIN'):
                qs = LeaveRequest.objects.all().order_by('-created_at')
            else:
                qs = LeaveRequest.objects.filter(client=client).order_by('-created_at')
            return Response({'results': [_serialize_leave(lr) for lr in qs]})
        except Exception as exc:
            return Response({'error': f'Server error: {exc}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class LeaveRequestActionView(APIView):
    """Approves or Rejects a leave request and notifies the employee on WhatsApp."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        client = _resolve_client(request)
        if getattr(request.user, 'is_superuser', False) or getattr(request.user, 'role', '') in ('SUPERADMIN', 'ADMIN'):
            lr = LeaveRequest.objects.filter(id=pk).first()
        else:
            lr = LeaveRequest.objects.filter(id=pk, client=client).first()
        if not lr:
            return Response({'error': 'Leave request not found.'}, status=status.HTTP_404_NOT_FOUND)

        action = (request.data.get('action') or '').strip().upper()
        remark = str(request.data.get('admin_remark') or '').strip()
        if action not in ('APPROVE', 'REJECT'):
            return Response({'error': 'action must be APPROVE or REJECT.'}, status=status.HTTP_400_BAD_REQUEST)

        lr.status = 'APPROVED' if action == 'APPROVE' else 'REJECTED'
        lr.admin_remark = remark
        lr.save()

        # Send WhatsApp notification to employee
        notified = False
        try:
            from apps.whatsapp.models import WhatsAppAccount
            from apps.whatsapp.meta_client import MetaCloudAPIClient
            account = (
                WhatsAppAccount.objects.filter(client=lr.client, connection_status='CONNECTED').first()
                or WhatsAppAccount.objects.filter(connection_status='CONNECTED').first()
                or WhatsAppAccount.objects.first()
            )
            if account and account.access_token and account.phone_number_id:
                mc = MetaCloudAPIClient(
                    phone_number_id=account.phone_number_id,
                    access_token=account.access_token,
                    waba_id=account.waba_id,
                )
                to_num = lr.phone_number if len(lr.phone_number) > 10 else f"91{lr.phone_number}"
                if lr.status == 'APPROVED':
                    msg = (
                        f"✅ *Leave Approved!*\n\n"
                        f"Hi *{lr.employee_name}* ({lr.employee_id}),\n"
                        f"Your *{lr.get_leave_type_display()}* from *{lr.from_date}* to *{lr.to_date}* has been *APPROVED*."
                    )
                else:
                    msg = (
                        f"❌ *Leave Rejected*\n\n"
                        f"Hi *{lr.employee_name}* ({lr.employee_id}),\n"
                        f"Your *{lr.get_leave_type_display()}* from *{lr.from_date}* to *{lr.to_date}* was *REJECTED*."
                    )
                if remark:
                    msg += f"\nRemark: {remark}"
                res = mc.send_text_message(to_num, msg)
                notified = bool(res.get('success'))
        except Exception:
            pass

        return Response({'success': True, 'leave': _serialize_leave(lr), 'whatsapp_notified': notified})


class ProductInquiryListView(APIView):
    """Lists all Carousel Book Now / Request Call Back leads."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        client = _resolve_client(request)
        if getattr(request.user, 'is_superuser', False) or getattr(request.user, 'role', '') in ('SUPERADMIN', 'ADMIN'):
            qs = ProductInquiry.objects.all().order_by('-created_at')
        elif client:
            qs = ProductInquiry.objects.filter(client=client).order_by('-created_at')
        else:
            qs = ProductInquiry.objects.none()
        return Response({
            'results': [
                {
                    'id': q.id,
                    'customer_name': q.customer_name,
                    'phone_number': q.phone_number,
                    'product_code': q.product_code,
                    'action': q.action,
                    'status': q.status,
                    'created_at': q.created_at.strftime('%d-%b-%Y %I:%M %p') if q.created_at else '',
                }
                for q in qs
            ]
        })


class ProductInquiryDetailView(APIView):
    """Confirm or Reject a booking/inquiry and notify the lorry owner on WhatsApp."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        client = _resolve_client(request)
        qs = ProductInquiry.objects.filter(id=pk)
        if not (getattr(request.user, 'is_superuser', False) or getattr(request.user, 'role', '') in ('SUPERADMIN', 'ADMIN')):
            qs = qs.filter(client=client)
        inq = qs.first()
        if not inq:
            return Response({'error': 'Booking not found'}, status=status.HTTP_404_NOT_FOUND)

        new_status = str(request.data.get('status', '')).upper()
        if new_status not in ('CONFIRMED', 'REJECTED'):
            return Response({'error': 'Invalid status'}, status=status.HTTP_400_BAD_REQUEST)

        inq.status = new_status
        inq.save(update_fields=['status'])

        if new_status == 'CONFIRMED' and inq.product_code:
            ParcelLoad.objects.filter(client=inq.client, load_code=inq.product_code).update(status='CONFIRMED')

        # Send WhatsApp notification to the lorry owner
        try:
            from apps.whatsapp.models import WhatsAppAccount
            from apps.whatsapp.meta_client import MetaCloudAPIClient
            acc = (
                WhatsAppAccount.objects.filter(client=inq.client, connection_status='CONNECTED').first()
                or WhatsAppAccount.objects.filter(connection_status='CONNECTED').first()
                or WhatsAppAccount.objects.first()
            )
            if acc and inq.phone_number:
                mc = MetaCloudAPIClient(acc.phone_number_id, acc.access_token)
                if new_status == 'CONFIRMED':
                    msg = f"🎉 *ஆர்டர் உறுதி செய்யப்பட்டது!*\n\n*{inq.product_code}* லோடுக்கான உங்கள் முன்பதிவு *{inq.client.name}* மூலம் உறுதி செய்யப்பட்டது. நன்றி!"
                else:
                    msg = f"❌ *ஆர்டர் தகவல்*\n\nமன்னிக்கவும், *{inq.client.name}* மூலம் *{inq.product_code}* லோடுக்கான உங்கள் கோரிக்கை தற்போது உறுதி செய்யப்படவில்லை."
                mc.send_text_message(inq.phone_number, msg)
        except Exception as e:
            print("BOOKING NOTIFY ERROR:", e)

        return Response({'id': inq.id, 'status': inq.status})


def _serialize_load(pl):
    return {
        'id': pl.id,
        'load_code': pl.load_code,
        'from_city': pl.from_city,
        'to_city': pl.to_city,
        'material_details': pl.material_details,
        'contact_phone': pl.contact_phone,
        'status': pl.status,
        'created_at': pl.created_at.strftime('%d-%b-%Y %I:%M %p') if pl.created_at else '',
    }


class ParcelLoadListCreateView(APIView):
    """List or create Parcel Loads for the current client."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        client = _resolve_client(request)
        if not client:
            return Response({'results': []})
        qs = ParcelLoad.objects.filter(client=client).order_by('-created_at')
        return Response({'results': [_serialize_load(pl) for pl in qs]})

    def post(self, request):
        client = _resolve_client(request)
        if not client:
            return Response({'error': 'No client workspace linked.'}, status=status.HTTP_400_BAD_REQUEST)
        d = request.data
        from_city = str(d.get('from_city') or '').strip()
        to_city = str(d.get('to_city') or '').strip()
        contact_phone = str(d.get('contact_phone') or '').strip()
        if not from_city or not to_city or not contact_phone:
            return Response({'error': 'from_city, to_city, and contact_phone are required.'}, status=status.HTTP_400_BAD_REQUEST)
        count = ParcelLoad.objects.filter(client=client).count() + 1
        load_code = str(d.get('load_code') or f"LD-{count:03d}").strip()
        pl = ParcelLoad.objects.create(
            client=client,
            load_code=load_code,
            from_city=from_city,
            to_city=to_city,
            material_details=str(d.get('material_details') or '').strip(),
            contact_phone=contact_phone,
            status='AVAILABLE',
        )
        return Response(_serialize_load(pl), status=status.HTTP_201_CREATED)


class ParcelLoadDetailView(APIView):
    """Update (e.g. Confirm Order) or delete a Parcel Load."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        client = _resolve_client(request)
        pl = ParcelLoad.objects.filter(id=pk, client=client).first()
        if not pl:
            return Response({'error': 'Load not found.'}, status=status.HTTP_404_NOT_FOUND)
        d = request.data
        for f in ('load_code', 'from_city', 'to_city', 'material_details', 'contact_phone', 'status'):
            if f in d:
                setattr(pl, f, str(d[f] or '').strip())
        pl.save()
        return Response(_serialize_load(pl))

    def delete(self, request, pk):
        client = _resolve_client(request)
        deleted, _ = ParcelLoad.objects.filter(id=pk, client=client).delete()
        if not deleted:
            return Response({'error': 'Load not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'success': True})
