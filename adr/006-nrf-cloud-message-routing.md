# 006: Receive device messages using nRF Cloud Message Routing

Previously device messages were received from nRF Cloud using an MQTT bridge
(mosquitto running on Fargate) that connected to nRF Cloud using an account
device certificate.

With the
[transition of nRF Cloud to the Memfault platform](https://docs.memfault.com/docs/nrfcloud/message-routing-transition),
the
[Message Routing Service](https://docs.memfault.com/docs/nrfcloud/message-routing)
is the supported way to receive device messages. It delivers batches of messages
via HTTP POST to a destination.

The destination is a Lambda function URL. The receiver authenticates requests
using the token (`x-api-key`) and the HMAC-SHA256 signature of the body
(`x-nrfcloud-signature`), and publishes the device messages to AWS IoT under the
same `data/` topics the MQTT bridge used, so that the existing IoT rules
continue to work.

This removes the Fargate service, the bridge certificates and CA, the account
device, and the container image build.
