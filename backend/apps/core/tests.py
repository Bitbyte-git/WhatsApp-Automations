from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework import status
from apps.authentication.models import User
from apps.clients.models import Client
from apps.whatsapp.models import WhatsAppAccount
from apps.templates_manager.models import MessageTemplate
from apps.inbox.models import Contact, Conversation, Message
from apps.billing.models import Wallet
from apps.billing.models import UsageRecord
from datetime import timedelta
from unittest.mock import patch
from django.utils import timezone

class BitByteSaaSTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        # Create Superadmin
        self.superadmin = User.objects.create_superuser(
            email='admin@bitbytetech.org',
            password='Password@123',
            full_name='Super Admin'
        )

        # Create Client 1 (Tenant 1)
        self.tenant1 = Client.objects.create(
            name='Alpha Corp',
            company_email='alpha@corp.com',
            phone_number='+919111111111'
        )
        self.wallet1 = Wallet.objects.create(client=self.tenant1, balance=500.0)
        self.user1 = User.objects.create_user(
            email='user1@alpha.com',
            password='Password@123',
            full_name='Alpha User',
            role='CLIENT_ADMIN',
            client=self.tenant1
        )

        # Create Client 2 (Tenant 2)
        self.tenant2 = Client.objects.create(
            name='Beta Retail',
            company_email='beta@retail.com',
            phone_number='+919222222222'
        )
        self.wallet2 = Wallet.objects.create(client=self.tenant2, balance=200.0)
        self.user2 = User.objects.create_user(
            email='user2@beta.com',
            password='Password@123',
            full_name='Beta User',
            role='CLIENT_ADMIN',
            client=self.tenant2
        )

        # Create contacts for Tenant 1 and 2
        self.contact1 = Contact.objects.create(
            client=self.tenant1,
            phone_number='+919876500001',
            name='Customer One'
        )
        self.contact2 = Contact.objects.create(
            client=self.tenant2,
            phone_number='+919876500002',
            name='Customer Two'
        )

    def test_authentication_login(self):
        resp = self.client.post('/api/auth/login/', {
            'email': 'admin@bitbytetech.org',
            'password': 'Password@123'
        })
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn('tokens', resp.data)
        self.assertIn('access', resp.data['tokens'])

    def test_tenant_isolation_contacts(self):
        # User 1 logs in
        login_resp = self.client.post('/api/auth/login/', {
            'email': 'user1@alpha.com',
            'password': 'Password@123'
        })
        token = login_resp.data['tokens']['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # User 1 fetches contacts
        resp = self.client.get('/api/inbox/contacts/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        # Should only see Tenant 1's contact, NEVER Tenant 2's contact
        contact_phones = [c['phone_number'] for c in resp.data['results']]
        self.assertIn(self.contact1.phone_number, contact_phones)
        self.assertNotIn(self.contact2.phone_number, contact_phones)

    def test_overview_analytics_real_data(self):
        # Superadmin overview
        self.client.force_authenticate(user=self.superadmin)
        resp = self.client.get('/api/analytics/overview/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['total_clients'], 2)
        self.assertEqual(resp.data['total_wallet_balance'], 700.0)
        self.assertEqual(resp.data['total_messages_sent'], 0)

    def test_meta_config_status_reports_unconfigured(self):
        self.client.force_authenticate(user=self.superadmin)
        resp = self.client.get('/api/whatsapp/status/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn('status_message', resp.data)


class UsageBreakdownTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.admin = User.objects.create_superuser(email='admin@example.com', password='testpass', full_name='Admin')
        self.tenant = Client.objects.create(name='First', company_email='first@example.com')
        self.other = Client.objects.create(name='Second', company_email='second@example.com')
        self.member = User.objects.create_user(
            email='member@example.com', password='testpass', full_name='Member',
            role='CLIENT_ADMIN', client=self.tenant,
        )
        self.now = timezone.now()
        for days, category in [(1, 'MARKETING'), (30, 'UTILITY'), (90, 'AUTHENTICATION'), (180, 'SERVICE'), (365, 'MARKETING'), (366, 'SERVICE'), (-1, 'UTILITY')]:
            record = UsageRecord.objects.create(client=self.tenant, category=category)
            UsageRecord.objects.filter(pk=record.pk).update(created_at=self.now - timedelta(days=days))
        UsageRecord.objects.create(client=self.other, category='MARKETING')

    def test_periods_include_the_boundary_and_exclude_older_records(self):
        self.api.force_authenticate(self.admin)
        expected = {
            '30d': {'marketing': 1, 'utility': 1, 'authentication': 0, 'service': 0},
            '90d': {'marketing': 1, 'utility': 1, 'authentication': 1, 'service': 0},
            '180d': {'marketing': 1, 'utility': 1, 'authentication': 1, 'service': 1},
            '365d': {'marketing': 2, 'utility': 1, 'authentication': 1, 'service': 1},
            'all': {'marketing': 2, 'utility': 2, 'authentication': 1, 'service': 2},
        }
        with patch('apps.analytics.views.timezone.now', return_value=self.now):
            for period, counts in expected.items():
                with self.subTest(period=period):
                    response = self.api.get('/api/analytics/usage/', {'range': period, 'client_id': self.tenant.pk})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.data['categories'], counts)

    def test_client_cannot_access_another_clients_usage(self):
        self.api.force_authenticate(self.member)
        response = self.api.get('/api/analytics/usage/', {'range': 'all', 'client_id': self.other.pk})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['categories'], {'marketing': 2, 'utility': 2, 'authentication': 1, 'service': 2})

    def test_user_without_a_client_cannot_access_usage(self):
        user = User.objects.create_user(email='unassigned@example.com', password='testpass', full_name='Unassigned')
        self.api.force_authenticate(user)
        response = self.api.get('/api/analytics/usage/', {'range': 'all'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(sum(response.data['categories'].values()), 0)

    def test_invalid_filters_do_not_return_platform_data(self):
        self.api.force_authenticate(self.admin)
        self.assertEqual(self.api.get('/api/analytics/usage/', {'range': 'invalid'}).status_code, 400)
        self.assertEqual(self.api.get('/api/analytics/usage/', {'client_id': 'invalid'}).status_code, 400)
        self.assertEqual(self.api.get('/api/analytics/usage/', {'client_id': '999999999999999999999'}).status_code, 400)
        response = self.api.get('/api/analytics/usage/', {'range': 'all', 'client_id': 999999})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(sum(response.data['categories'].values()), 0)


class TemplateWorkspaceIsolationTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.admin_client = Client.objects.create(
            name='Bit Byte Technologies',
            company_email='platform@example.com',
        )
        self.tenant_a = Client.objects.create(name='Tenant A', company_email='a@example.com')
        self.tenant_b = Client.objects.create(name='Tenant B', company_email='b@example.com')
        self.admin = User.objects.create_superuser(
            email='platform-admin@example.com',
            password='testpass',
            full_name='Platform Admin',
            client=self.tenant_a,
        )
        self.client_a_user = User.objects.create_user(
            email='tenant-a@example.com',
            password='testpass',
            full_name='Tenant A User',
            role='CLIENT_ADMIN',
            client=self.tenant_a,
        )
        self.admin_template = MessageTemplate.objects.create(
            client=self.admin_client,
            name='admin_template',
            category='MARKETING',
            body_text='Admin template',
        )
        self.tenant_a_template = MessageTemplate.objects.create(
            client=self.tenant_a,
            name='tenant_a_template',
            category='MARKETING',
            body_text='Tenant A template',
        )
        self.tenant_b_template = MessageTemplate.objects.create(
            client=self.tenant_b,
            name='tenant_b_template',
            category='MARKETING',
            body_text='Tenant B template',
        )

    def test_admin_default_template_list_uses_platform_workspace(self):
        self.api.force_authenticate(self.admin)
        response = self.api.get('/api/templates/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        names = {template['name'] for template in response.data['results']}
        self.assertEqual(names, {self.admin_template.name})

    def test_client_template_list_cannot_include_other_workspaces(self):
        self.api.force_authenticate(self.client_a_user)
        response = self.api.get('/api/templates/', {'client_id': self.tenant_b.pk})

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        names = {template['name'] for template in response.data['results']}
        self.assertEqual(names, {self.tenant_a_template.name})

    def test_admin_cannot_create_template_in_a_client_workspace(self):
        tenant_account = WhatsAppAccount.objects.create(
            client=self.tenant_a,
            business_name='Tenant A',
            waba_id='tenant-a-waba',
            phone_number='+919111111111',
            phone_number_id='tenant-a-phone-id',
        )
        self.api.force_authenticate(self.admin)
        response = self.api.post('/api/templates/', {
            'name': 'admin_created_for_tenant',
            'category': 'MARKETING',
            'language': 'en_US',
            'body_text': 'Template body',
            'client': self.tenant_a.pk,
            'whatsapp_account': tenant_account.pk,
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(MessageTemplate.objects.filter(name='admin_created_for_tenant').exists())

    def test_admin_sync_without_account_uses_platform_workspace(self):
        WhatsAppAccount.objects.create(
            client=self.admin_client,
            business_name='Bit Byte',
            waba_id='platform-waba',
            phone_number='+919944495366',
            phone_number_id='platform-phone-id',
            connection_status='CONNECTED',
        )
        WhatsAppAccount.objects.create(
            client=self.tenant_a,
            business_name='Tenant A',
            waba_id='tenant-a-waba',
            phone_number='+919111111111',
            phone_number_id='tenant-a-phone-id',
            connection_status='CONNECTED',
        )
        self.api.force_authenticate(self.admin)
        with patch('apps.templates_manager.views.MetaCloudAPIClient') as meta_client:
            meta_client.return_value.is_configured = True
            meta_client.return_value.fetch_templates.return_value = {
                'success': True,
                'templates': [{
                    'id': 'platform-template-id',
                    'name': 'synced_platform_template',
                    'category': 'MARKETING',
                    'language': 'en_US',
                    'status': 'APPROVED',
                    'components': [{'type': 'BODY', 'text': 'Platform template'}],
                }],
            }
            response = self.api.post('/api/templates/sync_from_meta/', {}, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(MessageTemplate.objects.filter(
            client=self.admin_client,
            name='synced_platform_template',
        ).exists())
        self.assertFalse(MessageTemplate.objects.filter(
            client=self.tenant_a,
            name='synced_platform_template',
        ).exists())


class EcommerceOptionsTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.tenant = Client.objects.create(name='Carousel Tenant', company_email='carousel@example.com')
        self.user = User.objects.create_user(
            email='carousel@example.com',
            password='testpass',
            full_name='Carousel User',
            role='CLIENT_ADMIN',
            client=self.tenant,
        )
        self.connected_account = WhatsAppAccount.objects.create(
            client=self.tenant,
            business_name='Connected WABA',
            waba_id='connected-waba',
            phone_number='+919111111111',
            phone_number_id='connected-phone-id',
            connection_status='CONNECTED',
        )
        self.disconnected_account = WhatsAppAccount.objects.create(
            client=self.tenant,
            business_name='Disconnected WABA',
            waba_id='disconnected-waba',
            phone_number='+919222222222',
            phone_number_id='disconnected-phone-id',
            connection_status='DISCONNECTED',
        )
        self.carousel_template = MessageTemplate.objects.create(
            client=self.tenant,
            whatsapp_account=self.connected_account,
            name='ten_product_carousel',
            category='MARKETING',
            status='APPROVED',
            body_text='Discover these products',
            carousel_cards=[
                {'body': '*{{1}}* is now {{2}}. Browse our products and offers today.', 'btn1': 'Book', 'btn2': 'Call'},
                {'body': '*{{1}}* is now {{2}}. Browse our products and offers today.', 'btn1': 'Book', 'btn2': 'Call'},
            ],
        )

    def test_options_show_workspace_accounts_and_compatible_approved_carousels(self):
        self.api.force_authenticate(self.user)
        response = self.api.get('/api/chatbot/ecommerce/options/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        account_ids = {account['id'] for account in response.data['accounts']}
        template_ids = {template['id'] for template in response.data['templates']}
        self.assertEqual(account_ids, {self.connected_account.id, self.disconnected_account.id})
        self.assertEqual(template_ids, {self.carousel_template.id})

    def _post_manual_carousel_campaign(self, phone_numbers, consent_confirmed=True):
        import json
        from django.core.files.uploadedfile import SimpleUploadedFile

        payload = {
            'name': 'Manual carousel test',
            'account_id': self.connected_account.id,
            'template_id': self.carousel_template.id,
            'cards': [
                {'product_name': f'Saree {index}', 'product_code': f'SR-{index}', 'price': '1000.00',
                 'offer_percentage': '5', 'currency': 'INR'}
                for index in range(2)
            ],
            'phone_numbers': phone_numbers,
            'consent_confirmed': consent_confirmed,
            'body_variables': [],
        }
        data = {
            'campaign_data': json.dumps(payload),
            'image_0': SimpleUploadedFile('card-0.png', b'\x89PNG\r\n\x1a\nimage', content_type='image/png'),
            'image_1': SimpleUploadedFile('card-1.png', b'\x89PNG\r\n\x1a\nimage', content_type='image/png'),
        }
        self.api.force_authenticate(self.user)
        with patch(
            'apps.chatbot.ecommerce._upload_to_cloudinary',
            return_value={'success': True, 'secure_url': 'https://cdn.example.com/carousel-card.png'},
        ):
            return self.api.post('/api/chatbot/ecommerce/campaigns/', data, format='multipart')

    def test_manual_unsaved_number_is_added_for_carousel_tracking(self):
        from apps.campaigns.models import CampaignRecipient

        response = self._post_manual_carousel_campaign(['6385257541'])

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        contact = Contact.objects.get(client=self.tenant, phone_number='916385257541')
        self.assertEqual(contact.status, 'OPTED_IN')
        self.assertTrue(CampaignRecipient.objects.filter(campaign_id=response.data['id'], contact=contact).exists())

    def test_manual_carousel_rejects_number_without_opt_in_confirmation(self):
        response = self._post_manual_carousel_campaign(['6385257541'], consent_confirmed=False)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Contact.objects.filter(client=self.tenant, phone_number='916385257541').exists())

    def test_manual_carousel_rejects_existing_opted_out_number(self):
        from apps.campaigns.models import Campaign

        Contact.objects.create(
            client=self.tenant,
            phone_number='+91 6385257541',
            status='OPTED_OUT',
        )

        response = self._post_manual_carousel_campaign(['6385257541'])

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Contact.objects.filter(client=self.tenant, status='OPTED_OUT').count(), 1)
        self.assertFalse(Campaign.objects.filter(client=self.tenant).exists())
