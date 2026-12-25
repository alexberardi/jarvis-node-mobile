// Maestro runScript (GraalJS, Maestro's `http` and `json`): clears the household's own sign-in
// app for PROVIDER (accounts.<p>.client_id and .client_secret, "" clears) in every household of
// the superuser, so accounts-set-up.yaml leaves the sandbox as it found it (not set up).
// Needs AUTH_URL and CC_URL (jarvisd's auth and command center APIs, as the host sees them),
// EMAIL and PASSWORD (the superuser), PROVIDER.
function call(method, url, body, token) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  var opts = { headers: headers };
  if (body) opts.body = JSON.stringify(body);
  var res = method === 'GET' ? http.get(url, opts) : method === 'PUT' ? http.put(url, opts) : http.post(url, opts);
  if (res.status < 200 || res.status > 299) {
    throw new Error(method + ' ' + url + ': ' + res.status + ' ' + res.body);
  }
  return res.body ? json(res.body) : null;
}

var token = call('POST', AUTH_URL + '/auth/login', { email: EMAIL, password: PASSWORD }).access_token;
var households = call('GET', AUTH_URL + '/households', null, token);
for (var i = 0; i < households.length; i++) {
  var base = CC_URL + '/api/v0/mobile/household/' + households[i].id + '/settings/accounts.' + PROVIDER;
  call('PUT', base + '.client_id', { value: '' }, token);
  if (PROVIDER !== 'spotify') call('PUT', base + '.client_secret', { value: '' }, token);
}
