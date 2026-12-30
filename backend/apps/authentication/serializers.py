from rest_framework import serializers
from django.contrib.auth import authenticate
from django.db import transaction
from rest_framework_simplejwt.tokens import RefreshToken
from apps.authentication.models import User
from apps.clients.models import Client, ClientMembership
from apps.billing.models import Wallet

class ClientSimpleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Client
        fields = ['id', 'name', 'slug', 'status']

class UserSerializer(serializers.ModelSerializer):
    client_details = ClientSimpleSerializer(source='client', read_only=True)
    client_name = serializers.CharField(source='client.name', read_only=True, default='')

    class Meta:
        model = User
        fields = [
            'id', 'email', 'full_name', 'phone_number',
            'role', 'client', 'client_name', 'client_details', 'is_active',
            'date_joined', 'updated_at'
        ]
        read_only_fields = ['id', 'date_joined', 'updated_at']

class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6)
    client_name = serializers.CharField(write_only=True)

    class Meta:
        model = User
        fields = ['email', 'password', 'full_name', 'phone_number', 'role', 'client_name']

    def validate(self, attrs):
        if 'client' in self.initial_data:
            raise serializers.ValidationError({'client': 'Registration cannot join an existing workspace.'})
        if attrs.get('role', 'CLIENT_ADMIN') != 'CLIENT_ADMIN':
            raise serializers.ValidationError({'role': 'Registration is limited to client administrators.'})
        if Client.objects.filter(name__iexact=attrs['client_name'].strip()).exists():
            raise serializers.ValidationError({'client_name': 'A client business with this name already exists.'})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        client_name = validated_data.pop('client_name').strip()
        password = validated_data.pop('password')
        validated_data['role'] = 'CLIENT_ADMIN'
        client = Client.objects.create(
            name=client_name,
            company_email=validated_data.get('email', '').strip().lower(),
            phone_number=validated_data.get('phone_number', '').strip(),
        )
        Wallet.objects.create(client=client, balance=0)
        validated_data['client'] = client
        user = User.objects.create_user(password=password, **validated_data)
        ClientMembership.objects.create(client=client, user=user, role='ADMIN')
        return user

class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        raw_email = attrs.get('email', '')
        email = raw_email.strip().lower()
        password = attrs.get('password', '').strip()

        if email and password:
            user = authenticate(email=email, password=password)
            if not user:
                # Fallback for case-insensitive email matching.
                existing_user = User.objects.filter(email__iexact=email).first()
                if existing_user and existing_user.check_password(password):
                    user = existing_user

            if not user:
                raise serializers.ValidationError('Invalid email or password.')
            if not user.is_active:
                raise serializers.ValidationError('User account is deactivated.')
        else:
            raise serializers.ValidationError('Must include "email" and "password".')

        attrs['user'] = user
        return attrs
