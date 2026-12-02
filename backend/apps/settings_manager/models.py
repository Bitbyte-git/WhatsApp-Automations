from django.db import models

class PlatformSetting(models.Model):
    """
    Global platform configuration for BitByte Technologies WhatsApp SaaS,
    including Meta App credentials, default rates, and system switches.
    """
    key = models.CharField(max_length=100, unique=True, db_index=True)
    value = models.TextField(blank=True)
    description = models.CharField(max_length=255, blank=True)
    is_secret = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.key

    @classmethod
    def get_setting(cls, key, default=''):
        obj = cls.objects.filter(key=key).first()
        return obj.value if obj else default

    @classmethod
    def get_effective_setting(cls, key, default=''):
        """Returns stripped value from PlatformSetting DB first, falling back to Django settings/.env."""
        from django.conf import settings
        try:
            db_val = cls.get_setting(key, '')
            if db_val and str(db_val).strip():
                return str(db_val).strip()
        except Exception:
            pass
        env_val = getattr(settings, key, default)
        return str(env_val).strip() if env_val else default

    @classmethod
    def set_setting(cls, key, value, description='', is_secret=False):
        obj, _ = cls.objects.update_or_create(
            key=key,
            defaults={'value': value, 'description': description, 'is_secret': is_secret}
        )
        return obj
