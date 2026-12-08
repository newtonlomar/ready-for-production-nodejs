/* global window, SwaggerUIBundle */
// Static init script so /docs needs no inline <script> and Helmet's strict CSP stays untouched.
window.ui = SwaggerUIBundle({
  url: '/openapi.json',
  dom_id: '#swagger-ui',
  deepLinking: true,
  presets: [SwaggerUIBundle.presets.apis],
});
