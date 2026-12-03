# 005: Single nRF Cloud account

Supersedes [004: Multiple MQTT bridges](./004-multiple-mqtt-bridges.md).

The backend integrates with exactly one nRF Cloud account. Its settings are
stored in SSM under `/<stackName>/thirdParty/nordic/`.

With the
[transition of nRF Cloud to the Memfault platform](https://docs.memfault.com/docs/nrfcloud/transition-guide),
API access is scoped to one organization and project using an organization auth
token. The second account is no longer needed, and supporting multiple accounts
complicates every integration (API credentials, MQTT bridges, health checks, and
the `account` attribute on devices, connections and FOTA jobs).

The `account` attribute that existing device records in DynamoDB may still have
is ignored.
