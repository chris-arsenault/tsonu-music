# Shared Ahara public PKCE web client (published by ahara-auth).
# Per-app access is enforced by the ALB jwt_claims rule on `ahara_apps`.
data "aws_ssm_parameter" "web_client_id" {
  name = "/ahara-auth/web-client-id"
}

locals {
  web_client_id = nonsensitive(data.aws_ssm_parameter.web_client_id.value)
}
