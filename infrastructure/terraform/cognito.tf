module "cognito_app" {
  source  = "git::https://github.com/chris-arsenault/ahara-tf-patterns.git//modules/cognito-app"
  name    = "${local.prefix}-app"
  cognito = module.ctx.cognito

  # Managed login: the admin sends people to the pool's pages and back to the
  # root of whichever site hostname they started on.
  public_oauth_client = true
  callback_urls       = [for hostname in local.frontend_hostnames : "https://${hostname}/"]
  logout_urls         = [for hostname in local.frontend_hostnames : "https://${hostname}/"]
}
