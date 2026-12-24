// Maestro runScript (GraalJS, Maestro's `http` and `json`): signs the superuser in through the
// API and mints a QR sign-in code for them (POST /auth/signin-codes), as the web app's Say hi
// step does. Needs AUTH_URL (jarvisd's auth API as the host sees it), EMAIL and PASSWORD.
// Sets output.signinCode.
function call(path, body, token) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  var res = http.post(AUTH_URL + path, { headers: headers, body: JSON.stringify(body) });
  if (res.status < 200 || res.status > 299) {
    throw new Error('POST ' + path + ': ' + res.status);
  }
  return json(res.body);
}

var token = call('/auth/login', { email: EMAIL, password: PASSWORD }).access_token;
output.signinCode = call('/auth/signin-codes', {}, token).code;
