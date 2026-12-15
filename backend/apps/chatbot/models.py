from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from apps.core.models import TimeStampedModel

class ChatbotConfiguration(TimeStampedModel):
    """
    AI Chatbot configuration per client tenant. Allows custom LLM provider,
    prompts, instructions, and human agent handover.
    """
    PROVIDER_CHOICES = [
        ('OPENROUTER', 'OpenRouter (Multi-model)'),
        ('OPENAI', 'OpenAI Direct'),
    ]

    client = models.OneToOneField(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='chatbot_config',
        db_index=True
    )
    whatsapp_account = models.ForeignKey(
        'whatsapp.WhatsAppAccount',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='chatbot_configs'
    )
    is_enabled = models.BooleanField(default=False, db_index=True)
    provider = models.CharField(max_length=30, choices=PROVIDER_CHOICES, default='OPENROUTER')
    model_name = models.CharField(max_length=100, default='openai/gpt-oss-20b')
    system_prompt = models.TextField(
        default="You are an official AI business assistant for BitByte Technologies. Answer customer questions politely, accurately, and professionally based strictly on company knowledge."
    )
    welcome_message = models.TextField(
        default="Hello! Welcome to BitByte WhatsApp Customer Care. How can we help you today?"
    )
    fallback_message = models.TextField(
        default="Thank you for your message. I am currently unable to answer that question. Our team will get back to you shortly."
    )
    handover_enabled = models.BooleanField(default=True)
    handover_keywords = models.CharField(
        max_length=255,
        default="human, agent, representative, operator, support",
        help_text="Comma-separated trigger keywords to initiate human agent handover"
    )
    handover_message = models.TextField(
        default="Connecting you to our customer support executive. Please wait a moment."
    )
    max_tokens = models.PositiveIntegerField(default=500)
    temperature = models.DecimalField(max_digits=3, decimal_places=2, default=0.7)
    interactive_flow = models.JSONField(default=dict, blank=True)

    def __str__(self):
        return f"Chatbot for {self.client.name} ({'Enabled' if self.is_enabled else 'Disabled'})"


class KnowledgeDocument(TimeStampedModel):
    """
    Knowledge base document or FAQ item for tenant chatbot context.
    Strictly isolated per client.
    """
    TYPE_CHOICES = [
        ('TEXT', 'Custom Text / Article'),
        ('FAQ', 'Q&A / FAQ Pair'),
        ('DOCUMENT', 'Policy / Product Spec'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='knowledge_documents',
        db_index=True
    )
    chatbot = models.ForeignKey(
        ChatbotConfiguration,
        on_delete=models.CASCADE,
        related_name='knowledge_documents'
    )
    title = models.CharField(max_length=255)
    content_type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='TEXT')
    content = models.TextField(help_text="Actual knowledge text or questions and answers")
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['client', 'is_active']),
        ]

    def __str__(self):
        return f"{self.title} ({self.client.name})"


class EmployeePayroll(TimeStampedModel):
    """Stores monthly payroll records uploaded via Excel per client."""
    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='employee_payrolls',
        db_index=True,
    )
    employee_id = models.CharField(max_length=32, db_index=True)
    employee_name = models.CharField(max_length=120)
    phone_number = models.CharField(max_length=15, db_index=True)
    department = models.CharField(max_length=100, blank=True)
    designation = models.CharField(max_length=100, blank=True)
    month = models.CharField(max_length=30, db_index=True)
    basic_salary = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    hra = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    allowances = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    gross_salary = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    pf_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    esi_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tds = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    loss_of_pay = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    net_salary = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    payment_status = models.CharField(max_length=30, default='Paid')
    payment_date = models.CharField(max_length=30, blank=True)

    class Meta:
        unique_together = ('client', 'employee_id', 'month')
        ordering = ['employee_id', '-created_at']

    def __str__(self):
        return f"{self.employee_id} - {self.employee_name} ({self.month})"


class LeaveRequest(TimeStampedModel):
    """Employee leave applications submitted via WhatsApp and reviewed in dashboard."""
    LEAVE_TYPES = [
        ('CASUAL', 'Casual Leave'),
        ('SICK', 'Sick Leave'),
        ('LOP', 'Loss of Pay (LOP)'),
        ('MATERNITY', 'Maternity Leave (90 Days)'),
        ('PATERNITY', 'Paternity Leave (10 Working Days)'),
    ]
    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('APPROVED', 'Approved'),
        ('REJECTED', 'Rejected'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='leave_requests',
        db_index=True,
    )
    employee_id = models.CharField(max_length=32, db_index=True)
    employee_name = models.CharField(max_length=120)
    phone_number = models.CharField(max_length=15, db_index=True)
    leave_type = models.CharField(max_length=20, choices=LEAVE_TYPES, default='CASUAL')
    from_date = models.CharField(max_length=30)
    to_date = models.CharField(max_length=30)
    reason = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING', db_index=True)
    admin_remark = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.employee_id} - {self.leave_type} ({self.status})"


class ProductInquiry(TimeStampedModel):
    """Stores customer Book Now / Request Call Back clicks from Carousel campaigns."""
    ACTION_CHOICES = [
        ('BOOKED', 'Book Now'),
        ('CALLBACK', 'Request Call Back'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='product_inquiries',
        db_index=True,
    )
    customer_name = models.CharField(max_length=120, blank=True)
    phone_number = models.CharField(max_length=20, db_index=True)
    product_code = models.CharField(max_length=64, db_index=True)
    action = models.CharField(max_length=20, choices=ACTION_CHOICES, default='BOOKED')
    status = models.CharField(max_length=20, default='NEW', db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.phone_number} - {self.product_code} ({self.action})"


class ParcelLoad(TimeStampedModel):
    """Live parcel/lorry loads managed by client and queried via WhatsApp bot."""
    STATUS_CHOICES = [
        ('AVAILABLE', 'Available'),
        ('CONFIRMED', 'Confirmed'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='parcel_loads',
        db_index=True,
    )
    load_code = models.CharField(max_length=32, db_index=True)
    from_city = models.CharField(max_length=100)
    to_city = models.CharField(max_length=100)
    material_details = models.CharField(max_length=255, blank=True)
    contact_phone = models.CharField(max_length=20)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='AVAILABLE', db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.load_code}: {self.from_city} -> {self.to_city} ({self.status})"


class EcommerceProduct(TimeStampedModel):
    client = models.ForeignKey('clients.Client', on_delete=models.CASCADE, related_name='ecommerce_products')
    name = models.CharField(max_length=120)
    code = models.CharField(max_length=64)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    offer_percentage = models.DecimalField(
        max_digits=5, decimal_places=2, default=0,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    currency = models.CharField(max_length=3, default='INR')
    description = models.CharField(max_length=255, blank=True)
    image_url = models.URLField(max_length=1024)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['-created_at']
        unique_together = [('client', 'code')]


class EcommerceCampaignCard(models.Model):
    campaign = models.ForeignKey('campaigns.Campaign', on_delete=models.CASCADE, related_name='ecommerce_cards')
    product = models.ForeignKey(EcommerceProduct, on_delete=models.SET_NULL, null=True, blank=True)
    card_index = models.PositiveSmallIntegerField()
    product_name = models.CharField(max_length=120)
    product_code = models.CharField(max_length=64)
    description = models.CharField(max_length=255, blank=True)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    offer_percentage = models.DecimalField(
        max_digits=5, decimal_places=2, default=0,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    offer_price = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3)
    image_url = models.URLField(max_length=1024)

    class Meta:
        ordering = ['card_index']
        unique_together = [('campaign', 'card_index')]


class EcommerceInquiry(TimeStampedModel):
    STATUS_CHOICES = [('NEW', 'New'), ('CONTACTED', 'Contacted'), ('CONFIRMED', 'Confirmed'), ('CLOSED', 'Closed')]
    ACTION_CHOICES = [('BOOK', 'Book Now'), ('CALL', 'Request Call Back')]

    client = models.ForeignKey('clients.Client', on_delete=models.CASCADE, related_name='ecommerce_inquiries')
    card = models.ForeignKey(EcommerceCampaignCard, on_delete=models.PROTECT, related_name='inquiries')
    customer_name = models.CharField(max_length=255, blank=True)
    phone_number = models.CharField(max_length=50)
    action = models.CharField(max_length=8, choices=ACTION_CHOICES)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default='NEW')
    notes = models.TextField(blank=True)
    webhook_message_id = models.CharField(max_length=255, unique=True)

    class Meta:
        ordering = ['-created_at']


class EmployeeAttendance(TimeStampedModel):
    """Stores monthly attendance records uploaded via Excel per client."""
    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='employee_attendances',
        db_index=True,
    )
    employee_id = models.CharField(max_length=32, db_index=True)
    employee_name = models.CharField(max_length=120)
    phone_number = models.CharField(max_length=15, db_index=True)
    department = models.CharField(max_length=100, blank=True)
    month = models.CharField(max_length=30, db_index=True)
    total_working_days = models.PositiveIntegerField(default=0)
    present_days = models.PositiveIntegerField(default=0)
    absent_days = models.PositiveIntegerField(default=0)
    leave_days = models.PositiveIntegerField(default=0)
    late_marks = models.PositiveIntegerField(default=0)
    overtime_hours = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    attendance_percentage = models.DecimalField(max_digits=5, decimal_places=2, default=0)

    class Meta:
        unique_together = ('client', 'employee_id', 'month')
        ordering = ['employee_id', '-created_at']

    def __str__(self):
        return f"{self.employee_id} - {self.employee_name} ({self.month})"


class LeaveRequest(TimeStampedModel):
    """Employee leave applications submitted via WhatsApp and reviewed in dashboard."""
    LEAVE_TYPES = [
        ('CASUAL', 'Casual Leave'),
        ('SICK', 'Sick Leave'),
        ('LOP', 'Loss of Pay (LOP)'),
        ('MATERNITY', 'Maternity Leave (90 Days)'),
        ('PATERNITY', 'Paternity Leave (10 Working Days)'),
    ]
    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('APPROVED', 'Approved'),
        ('REJECTED', 'Rejected'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='leave_requests',
        db_index=True,
    )
    employee_id = models.CharField(max_length=32, db_index=True)
    employee_name = models.CharField(max_length=120)
    phone_number = models.CharField(max_length=15, db_index=True)
    leave_type = models.CharField(max_length=20, choices=LEAVE_TYPES, default='CASUAL')
    from_date = models.CharField(max_length=30)
    to_date = models.CharField(max_length=30)
    reason = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PENDING', db_index=True)
    admin_remark = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.employee_id} - {self.leave_type} ({self.status})"


class ProductInquiry(TimeStampedModel):
    """Stores customer Book Now / Request Call Back clicks from Carousel campaigns."""
    ACTION_CHOICES = [
        ('BOOKED', 'Book Now'),
        ('CALLBACK', 'Request Call Back'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='product_inquiries',
        db_index=True,
    )
    customer_name = models.CharField(max_length=120, blank=True)
    phone_number = models.CharField(max_length=20, db_index=True)
    product_code = models.CharField(max_length=64, db_index=True)
    action = models.CharField(max_length=20, choices=ACTION_CHOICES, default='BOOKED')
    status = models.CharField(max_length=20, default='NEW', db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.phone_number} - {self.product_code} ({self.action})"


class ParcelLoad(TimeStampedModel):
    """Live parcel/lorry loads managed by client and queried via WhatsApp bot."""
    STATUS_CHOICES = [
        ('AVAILABLE', 'Available'),
        ('CONFIRMED', 'Confirmed'),
    ]

    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='parcel_loads',
        db_index=True,
    )
    load_code = models.CharField(max_length=32, db_index=True)
    from_city = models.CharField(max_length=100)
    to_city = models.CharField(max_length=100)
    material_details = models.CharField(max_length=255, blank=True)
    contact_phone = models.CharField(max_length=20)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='AVAILABLE', db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.load_code}: {self.from_city} -> {self.to_city} ({self.status})"
