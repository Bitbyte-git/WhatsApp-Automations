from rest_framework import serializers
from django.db import transaction
from django.contrib.auth import get_user_model
from apps.clients.models import Client, ClientMembership
from apps.billing.models import Wallet

User = get_user_model()


class ClientSerializer(serializers.ModelSerializer):
    accounts_count = serializers.IntegerField(source='whatsapp_accounts.count', read_only=True)
    users_count = serializers.IntegerField(source='users.count', read_only=True)
    wallet_balance = serializers.DecimalField(source='wallet.balance', max_digits=12, decimal_places=2, read_only=True)
    effective_rates = serializers.SerializerMethodField()

    # Optional onboarding fields used when Admin creates a Client with login credentials
    full_name = serializers.CharField(write_only=True, required=False, allow_blank=True)
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, min_length=6)

    class Meta:
        model = Client
        fields = [
            'id', 'name', 'slug', 'company_email', 'phone_number',
            'address', 'website', 'timezone', 'status',
            'max_whatsapp_accounts', 'notes', 'accounts_count',
            'users_count', 'wallet_balance',
            'marketing_rate', 'utility_rate', 'service_rate', 'authentication_rate',
            'effective_rates',
            'created_at', 'updated_at',
            'full_name', 'password',
        ]
        read_only_fields = ['id', 'slug', 'effective_rates', 'created_at', 'updated_at']

    def get_effective_rates(self, obj):
        from apps.billing.services import get_client_effective_rates
        return get_client_effective_rates(obj)

    def update(self, instance, validated_data):
        req = self.context.get('request')
        if not req or not getattr(req.user, 'is_superadmin', False):
            for field in ('marketing_rate', 'utility_rate', 'service_rate', 'authentication_rate'):
                validated_data.pop(field, None)
        return super().update(instance, validated_data)

    def validate_company_email(self, value):
        return value.strip().lower()

    def validate(self, attrs):
        if self.instance is None:
            name = (attrs.get('name') or '').strip()
            email = (attrs.get('company_email') or '').strip().lower()
            password = attrs.get('password') or ''

            if name and Client.objects.filter(name__iexact=name).exists():
                raise serializers.ValidationError({'name': 'A client business with this name already exists.'})

            if password and email and User.objects.filter(email__iexact=email).exists():
                raise serializers.ValidationError({'company_email': 'A login account with this email already exists.'})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        full_name = (validated_data.pop('full_name', '') or '').strip()
        password = validated_data.pop('password', '') or ''

        client = super().create(validated_data)
        Wallet.objects.get_or_create(client=client, defaults={'balance': 0.0000})

        if password:
            user = User.objects.create_user(
                email=client.company_email,
                password=password,
                full_name=full_name or client.name,
                phone_number=client.phone_number or '',
                role='CLIENT_ADMIN',
                client=client,
                is_active=True,
            )
            ClientMembership.objects.get_or_create(
                client=client,
                user=user,
                defaults={'role': 'ADMIN'},
            )
        return client


class ClientMembershipSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    client_name = serializers.CharField(source='client.name', read_only=True)

    class Meta:
        model = ClientMembership
        fields = ['id', 'client', 'client_name', 'user', 'user_email', 'user_name', 'role', 'created_at']
        read_only_fields = ['id', 'created_at']


class ClientApiKeySerializer(serializers.ModelSerializer):
    client_name = serializers.CharField(source='client.name', read_only=True)

    class Meta:
        from apps.clients.models import ClientApiKey
        model = ClientApiKey
        fields = [
            'id', 'client', 'client_name', 'project_name',
            'key', 'template_name', 'is_active', 'last_used_at',
            'created_at'
        ]
        read_only_fields = ['id', 'key', 'client', 'last_used_at', 'created_at']
