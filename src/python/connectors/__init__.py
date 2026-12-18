"""Connected apps. Each provider is one Connector subclass in its own module;
adding another (Garmin, Oura, another food log…, or a service like the coach's Claude key) means writing a module and
listing it in default_connectors(). The server's /api/connectors and
/connect/<id>/... routes and the Setup "Connected apps" panel are generic
and pick it up from there.
"""

from .base import (AppConfig, Connector, ConnectorContext, ConnectorError, CredentialStore, Http,
                   HttpError, OAuthStates)
from .anthropic import AnthropicConnector
from .intervals import IntervalsConnector
from .macrosfirst import MacrosFirstConnector
from .strava import StravaConnector


def default_connectors():
    return [StravaConnector(), IntervalsConnector(), MacrosFirstConnector(), AnthropicConnector()]


class Registry:
    def __init__(self, connectors):
        self._by_id = {c.id: c for c in connectors}

    def __getitem__(self, cid):
        return self._by_id[cid]

    def get(self, cid):
        return self._by_id.get(cid)

    def all(self):
        return list(self._by_id.values())


def import_legacy_credentials(ctx, registry):
    """Copies credentials from where the app kept them before connectors
    (secrets/tokens.json, intervals/MacrosFirst keys in config.json) into
    connections.json, once per connector. The old copies are left in place
    (nothing is deleted on upgrade) and stop being read; Disconnect removes
    both. Returns the ids imported this time."""
    done = []
    for c in registry.all():
        if ctx.credentials.import_once(c.id, lambda c=c: c.import_legacy(ctx)):
            done.append(c.id)
    return done


__all__ = ["AppConfig", "Connector", "ConnectorContext", "ConnectorError", "CredentialStore", "Http",
           "HttpError", "OAuthStates", "Registry", "default_connectors", "import_legacy_credentials",
           "StravaConnector", "IntervalsConnector", "MacrosFirstConnector", "AnthropicConnector"]
