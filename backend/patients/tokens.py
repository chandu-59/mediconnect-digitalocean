from datetime import timedelta

from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken


class AndroidRefreshToken(RefreshToken):
    lifetime = timedelta(days=30)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if self.token is None:
            self["session_exp"] = self["exp"]


class SessionRefreshToken(RefreshToken):
    """Keep the original Android deadline when Simple JWT rotates the token."""

    def set_exp(self, claim="exp", from_time=None, lifetime=None):
        if claim == "exp" and "session_exp" in self:
            self["exp"] = self["session_exp"]
        else:
            super().set_exp(claim, from_time, lifetime)

    @property
    def access_token(self):
        access = super().access_token
        if "session_exp" in self:
            access["exp"] = min(access["exp"], self["session_exp"])
        return access


class SessionRefreshSerializer(TokenRefreshSerializer):
    token_class = SessionRefreshToken
