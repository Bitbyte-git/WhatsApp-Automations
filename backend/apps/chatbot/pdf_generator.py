import io
import os
from django.conf import settings
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet


def _get_logo_path():
    candidates = [
        os.path.join(settings.BASE_DIR.parent, 'frontend', 'public', 'assets', 'loading-logo.jpeg'),
        os.path.join(settings.BASE_DIR, 'static', 'loading-logo.jpeg'),
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return None


def _build_pdf_bytes(title, subtitle, headers, rows, password):
    buf = io.BytesIO()
    enc = StandardEncryption(password, canPrint=1, canModify=0, canCopy=0, canAnnotate=0)
    doc = SimpleDocTemplate(buf, pagesize=A4, encrypt=enc, topMargin=15 * mm, bottomMargin=15 * mm)
    styles = getSampleStyleSheet()
    elements = []

    logo_path = _get_logo_path()
    if logo_path:
        try:
            elements.append(Image(logo_path, width=22 * mm, height=22 * mm))
            elements.append(Spacer(1, 4 * mm))
        except Exception:
            pass

    elements.append(Paragraph(f"<b>Bit Byte Technologies</b>", styles['Title']))
    elements.append(Paragraph(f"<b>{title}</b>", styles['Heading2']))
    elements.append(Paragraph(subtitle, styles['Normal']))
    elements.append(Spacer(1, 6 * mm))

    table_data = [headers] + rows
    table = Table(table_data, repeatRows=1)
    table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#075E54')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#CBD5E1')),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F8FAFC')]),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ]))
    elements.append(table)
    elements.append(Spacer(1, 8 * mm))
    elements.append(Paragraph("<i>This document is password-protected with your registered 10-digit mobile number.</i>", styles['Normal']))

    doc.build(elements)
    return buf.getvalue()


def generate_payroll_pdf(emp_name, emp_id, phone, payrolls):
    headers = ['Month', 'Basic', 'HRA', 'Allow.', 'Gross', 'PF', 'TDS', 'LOP', 'Net Salary', 'Status']
    rows = [
        [
            p.month,
            f"{p.basic_salary:,.0f}",
            f"{p.hra:,.0f}",
            f"{p.allowances:,.0f}",
            f"{p.gross_salary:,.0f}",
            f"{p.pf_deduction:,.0f}",
            f"{p.tds:,.0f}",
            f"{p.loss_of_pay:,.0f}",
            f"Rs.{p.net_salary:,.2f}",
            p.payment_status,
        ]
        for p in payrolls[:4]
    ]
    return _build_pdf_bytes(
        title="Employee Payslip & 4-Month Payroll Statement",
        subtitle=f"Employee: <b>{emp_name}</b> ({emp_id}) | Mobile: {phone}",
        headers=headers,
        rows=rows,
        password=phone,
    )


def generate_attendance_pdf(emp_name, emp_id, phone, attendances):
    headers = ['Month', 'Working Days', 'Present', 'Absent', 'Leave', 'Late', 'OT (Hrs)', 'Attendance %']
    rows = [
        [
            a.month,
            str(a.total_working_days),
            str(a.present_days),
            str(a.absent_days),
            str(a.leave_days),
            str(a.late_marks),
            str(a.overtime_hours),
            f"{a.attendance_percentage}%",
        ]
        for a in attendances[:4]
    ]
    return _build_pdf_bytes(
        title="Employee 4-Month Attendance Report",
        subtitle=f"Employee: <b>{emp_name}</b> ({emp_id}) | Mobile: {phone}",
        headers=headers,
        rows=rows,
        password=phone,
    )
