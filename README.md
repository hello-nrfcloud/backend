# `hello.nrfcloud.com` backend

[![GitHub Actions](https://github.com/hello-nrfcloud/backend/workflows/Test%20and%20Release/badge.svg)](https://github.com/hello-nrfcloud/backend/actions/workflows/test-and-release.yaml)
[![semantic-release](https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg)](https://github.com/semantic-release/semantic-release)
[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen.svg)](https://renovatebot.com)
[![@commitlint/config-conventional](https://img.shields.io/badge/%40commitlint-config--conventional-brightgreen)](https://github.com/conventional-changelog/commitlint/tree/master/@commitlint/config-conventional)
[![code style: prettier](https://img.shields.io/badge/code_style-prettier-ff69b4.svg)](https://github.com/prettier/prettier/)
[![ESLint: TypeScript](https://img.shields.io/badge/ESLint-TypeScript-blue.svg)](https://github.com/typescript-eslint/typescript-eslint)

Cloud backend for [`hello.nrfcloud.com`](https://github.com/hello-nrfcloud/web)
developed using [AWS CDK](https://aws.amazon.com/cdk) in
[TypeScript](https://www.typescriptlang.org/).

## Installation in your AWS account

### Setup

[Provide your AWS credentials](https://docs.aws.amazon.com/cli/latest/userguide/cli-chap-authentication.html).

### Install the dependencies

```bash
npm ci
```

#### Node & NPM

This project requires Node.js `>=26.13.1 <27` and npm `>=12.2.3 <13` (enforced
via `check-node-version` on `npm install` and `npm ci`). The check is skipped
during `npm publish` and `npm pack`, so it does not interfere with
`semantic-release`, which runs its own dependency installation as part of the
release process.

The CoAP simulator is written in Golang, which needs to be
[present on the local system](https://go.dev/dl/).

## TypeScript 6 and 7

This repo
[runs TypeScript 6 and 7 side by side](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0),
[so that eslint works](https://github.com/typescript-eslint/typescript-eslint/issues/10940#issuecomment-4922812181).

### Run once

Configure the nRF Cloud project, the MQTT bridge, and create the device used for
the health checks.

The backend uses the project-scoped nRF Cloud API
(`/v1/organizations/<organization>/projects/<project>/...`), which authenticates
using an
[Organization Auth Token](https://docs.memfault.com/docs/platform/organization-auth-tokens)
(see the
[transition guide](https://docs.memfault.com/docs/nrfcloud/transition-guide)).
The slugs are shown in _Project Settings > General_.

The Organization Auth Token needs these permissions (see the
[REST API transition guide](https://docs.memfault.com/docs/nrfcloud/rest-api-transition)
and the [API reference](https://docs.memfault.com/api)):

- `device:read`: the backend reads the device state (shadow) and the location
  history.
- `device:write`: the backend updates the device state (configuration changes
  sent from the web application).

The documentation does not list a permission for these endpoints, which only the
CLI uses with the token:

- creating devices in bulk (`import-device`, `import-devices`,
  `create-health-check-device`) and reading the bulk operation status
  (`get-nrfcloud-bulkops-status`),
- listing and showing devices (`list-devices`, `show-device`,
  `show-nrfcloud-account`).

The legacy API key is still needed for FOTA, which has not been migrated yet
(see [#1914](https://github.com/hello-nrfcloud/backend/issues/1914)), and for
the MQTT bridge: `initialize-nrfcloud-account` creates the account device the
bridge uses to connect to nRF Cloud.

```bash
./cli.sh configure-account organizationAuthToken <Organization Auth Token> # e.g. oat_...
./cli.sh configure-account organizationSlug <organization slug>
./cli.sh configure-account projectSlug <project slug>
./cli.sh configure-account apiKey <API key> # legacy API key, used for FOTA and the MQTT bridge
./cli.sh initialize-nrfcloud-account
./cli.sh create-health-check-device
```

#### nRF Cloud Location Services Service Key

The single-cell geo-location features uses the nRF Cloud
[Ground Fix API](https://api.nrfcloud.com/v1#tag/Ground-Fix) which requires the
service to be enabled in the account's plan. Manage the account at
<https://nrfcloud.com/#/manage-plan>.

#### Memfault integration

The backend fetches device metrics from [Memfault](https://memfault.com/). This
is a second Memfault project, separate from the nRF Cloud project configured
above, because the
[hello.nrfcloud.com firmware](https://github.com/hello-nrfcloud/firmware)
reports its metrics into that project. The nRF Cloud project is used for the
location services and the device API.

For this you need to configure the settings for your Memfault project:

```bash
./cli.sh configure-memfault organizationAuthToken <organizationAuthToken> # e.g. oat_18By8mEdkEj666666666666kIt9HwsMZ
./cli.sh configure-memfault organizationSlug <organizationSlug> # e.g. hello-nrfcloud123456
./cli.sh configure-memfault projectSlug <projectSlug> # e.g. prod
```

### Build the docker images

Some of the feature are run from docker containers, ensure they have been built
and published before deploying the solutions.

```bash
export MQTT_BRIDGE_CONTAINER_TAG=$(./cli.sh build-container mqtt-bridge)

# You can add these outputs to your .env file
echo MQTT_BRIDGE_CONTAINER_TAG=$MQTT_BRIDGE_CONTAINER_TAG
```

### Deploy

```bash
npx cdk bootstrap # if this is the first time you use CDK in this account
npx cdk deploy --all
```

## What messages MQTT bridge forwards

According to nRF Cloud documentation,
[Setting up a message bridge](https://docs.nordicsemi.com/bundle/nrf-cloud/page/Devices/MessagesAndAlerts/SetupMessageBridge.html),
all messages under `<stage>/<team id>/m/#` are bridged. Since the messages are
forwarded from nRF Cloud, therefore all messages are following the protocol
described
[here](https://github.com/nRFCloud/application-protocols/tree/v1/schemas).

**Note** Shadow data will **NOT** be forwarded to MQTT bridge since they are
using topic as `$aws/things/${deviceId}/shadow/update`

## Continuous Deployment using GitHub Actions

After deploying the stack manually once,

- configure a GitHub Actions environment named `production`
- create the secret `AWS_ROLE` with the value
  `arn:aws:iam::<account ID>:role/<stack name>-cd` and a variable (use the
  `cdRoleArn` stack output)
- create the variable `AWS_REGION` with the value `<region>` (your region)
- create the variable `STACK_NAME` with the value `<stack name>` (your stack
  name)

to enable continuous deployment.

```bash
gh secret set AWS_ROLE --env production --body `arn:aws:iam::<account ID>:role/<stack name>-cd`
gh variable set AWS_REGION --env production --body <region>
gh variable set STACK_NAME --env production --body <stack name>
```

### Custom API domain

Optionally, a custom API domain can be configured.

For this, create a certificate for the domain name in the Certificate Manager of
the production account in the region of the deployment.

Create a role in the account that manages the domain name, to allow the the
production account to update the CNAME for the API domain with these permissions
(make sure to replace `<Hosted Zone ID>`, `<api domain name>`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "route53:ChangeResourceRecordSets",
      "Resource": "arn:aws:route53:::hostedzone/<Hosted Zone ID>",
      "Condition": {
        "ForAllValues:StringEquals": {
          "route53:ChangeResourceRecordSetsNormalizedRecordNames": [
            "<api domain name>"
          ],
          "route53:ChangeResourceRecordSetsRecordTypes": ["CNAME"],
          "route53:ChangeResourceRecordSetsActions": ["UPSERT"]
        }
      }
    },
    {
      "Effect": "Allow",
      "Action": "route53:ListHostedZonesByName",
      "Resource": "*"
    }
  ]
}
```

Then, for continuous deployment:

- create the variable `API_DOMAIN_NAME` with the name of the api domain, e.g.
  `api.hello.nordicsemi.cloud`
- create the secret `API_DOMAIN_ROUTE_53_ROLE_ARN` with the role ARN of the role
  that allows the production account to update the CNAME for the API domain.

```bash
gh variable set API_DOMAIN_NAME --env production --body api.sim-details.nordicsemi.cloud
gh secret set API_DOMAIN_ROUTE_53_ROLE_ARN --env production --body arn:aws:iam::<account ID>:role/<role name>
```

## Websocket Protocol

Message received from MQTT bridge will be published to websocket connection that
associates with the same device id.

Messages will be converted using
[`@hello.nrfcloud.com/proto`](https://github.com/hello-nrfcloud/proto).
