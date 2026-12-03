'use strict';

const https = require('https');
const { DynamoDBClient, GetItemCommand, PutItemCommand, DeleteItemCommand, ScanCommand } = require('@aws-sdk/client-dynamodb');
const { SSMClient, GetParametersCommand } = require('@aws-sdk/client-ssm');
const { CognitoIdentityProviderClient, InitiateAuthCommand } = require('@aws-sdk/client-cognito-identity-provider');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const dynamo  = new DynamoDBClient({ region: 'us-east-2' });
const ssm     = new SSMClient({ region: 'us-east-2' });
const cognito = new CognitoIdentityProviderClient({ region: 'us-east-2' });
const s3      = new S3Client({ region: 'us-east-2' });
const TABLE   = 'autism-pathways-users';
// Where admin alerts go (provider sign-ups and submissions, Safe Space reports,
// hardship applications, claims, Policy Watch). Still sent FROM contact@.
const ADMIN_ALERT_EMAIL = 'jfielding@violetbridgefoundation.org';
const BUCKET  = 'ap-documents-988261628792-us-east-2-an';

// ─── Cloud backup kill switch ─────────────────────────────────────────────────
// Paused 2026-07-15. Backup was never opt-in: signing in silently started it, and
// nobody was asked or told. Until the app ships a real consent prompt, we stop
// COLLECTING new data. Restore and delete stay live so the ~21 families who already
// have a backup can still recover it or erase it — pausing writes must not strand
// anyone's data or quietly destroy it.
//
// To re-enable after consent ships: set env var SYNC_WRITES_ENABLED=true on the
// Lambda (Configuration → Environment variables). No code change, no deploy.
// Absent or any other value = paused (fail-safe toward not collecting).
const SYNC_WRITES_ENABLED = process.env.SYNC_WRITES_ENABLED === 'true';

// ─── Secrets ──────────────────────────────────────────────────────────────────
let _secrets = null;
async function getSecrets() {
  if (_secrets) return _secrets;
  const res = await ssm.send(new GetParametersCommand({
    Names: ['/autism-pathways/stripe-secret-key', '/autism-pathways/stripe-webhook-secret'],
    WithDecryption: true
  }));
  _secrets = {};
  res.Parameters.forEach(p => {
    if (p.Name.includes('stripe-secret-key'))     _secrets.stripeSecret  = p.Value;
    if (p.Name.includes('stripe-webhook-secret')) _secrets.webhookSecret = p.Value;
  });
  return _secrets;
}

// ─── Cognito ──────────────────────────────────────────────────────────────────
const crypto        = require('crypto');
const USER_POOL_ID  = 'us-east-2_cRdQiPSDK';
const APP_CLIENT_ID = '1pude0u2krj3qbt48ij0igooeb';
const COGNITO_ISS   = `https://cognito-idp.us-east-2.amazonaws.com/${USER_POOL_ID}`;

// Pools whose access tokens this shared backend trusts. Each app has its OWN Cognito
// pool for family auth (kept separate per security review), but they share this
// provider/community backend. Add a pool here to let its signed-in users write.
const TRUSTED_POOLS = [
  { poolId: 'us-east-2_cRdQiPSDK', clientId: '1pude0u2krj3qbt48ij0igooeb' }, // Autism Pathways
  { poolId: 'us-east-2_1RthN5Ood', clientId: '3sfhgisarr162s26rmin8m9rii' }, // Disability Pathways
  { poolId: 'us-east-2_ItWbngVEk', clientId: '2ukidn15p3ou1o3ivkh0ajobib' }, // Adult Pathways
];
const ISS_TO_POOL = {};
TRUSTED_POOLS.forEach(p => { ISS_TO_POOL[`https://cognito-idp.us-east-2.amazonaws.com/${p.poolId}`] = p; });
const TRUSTED_CLIENT_IDS = new Set(TRUSTED_POOLS.map(p => p.clientId));

// appId -> which pool/client a native social sign-in (Apple/Google) mints the user in.
const POOL_BY_APP = {
  ap:    { poolId: 'us-east-2_cRdQiPSDK', clientId: '1pude0u2krj3qbt48ij0igooeb' },
  dp:    { poolId: 'us-east-2_1RthN5Ood', clientId: '3sfhgisarr162s26rmin8m9rii' },
  adult: { poolId: 'us-east-2_ItWbngVEk', clientId: '2ukidn15p3ou1o3ivkh0ajobib' },
};

// Fast path: Cognito GetUser API. Works for password/SRP/admin-auth tokens, which carry
// the aws.cognito.signin.user.admin scope. Rejects (so we fall back) for Hosted-UI/Google
// tokens, which lack that scope ("Access Token does not have required scopes").
function cognitoGetUserViaApi(accessToken) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ AccessToken: accessToken });
    const req  = https.request({
      hostname: 'cognito-idp.us-east-2.amazonaws.com',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': 'AWSCognitoIdentityProviderService.GetUser',
        'Content-Length': Buffer.byteLength(body)
      }
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(data); } catch (_) {}
        if (res.statusCode !== 200) return reject(new Error(parsed.message || 'Invalid token'));
        const attrs = parsed.UserAttributes || [];
        const getAttr = (n) => attrs.find(a => a.Name === n)?.Value || '';
        resolve({ sub: parsed.Username, email: getAttr('email'), phoneNumber: getAttr('phone_number'), givenName: getAttr('given_name'), familyName: getAttr('family_name') });
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// Cognito JWKS (public signing keys) per issuer, cached across invocations.
const _jwksByIss = {};
function getJwks(iss) {
  if (_jwksByIss[iss]) return Promise.resolve(_jwksByIss[iss]);
  return new Promise((resolve, reject) => {
    https.get(`${iss}/.well-known/jwks.json`, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const map = {};
          (JSON.parse(d).keys || []).forEach(k => { map[k.kid] = k; });
          _jwksByIss[iss] = map; resolve(map);
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

// Verify a Cognito ACCESS token (RS256 signature + standard claims). Returns the claims.
// This is the security check for the fallback path — a forged/expired token fails here.
async function verifyCognitoAccessToken(token) {
  const parts = (token || '').split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [h64, p64, s64] = parts;
  const header  = JSON.parse(Buffer.from(h64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(p64, 'base64url').toString('utf8'));
  if (header.alg !== 'RS256') throw new Error('Unexpected token algorithm');
  // Multi-pool: the token's issuer must be one we trust; verify against THAT pool's keys.
  const pool = ISS_TO_POOL[payload.iss];
  if (!pool) throw new Error('Bad issuer');
  const jwk = (await getJwks(payload.iss))[header.kid];
  if (!jwk) throw new Error('Unknown signing key');
  const pub = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok  = crypto.verify('RSA-SHA256', Buffer.from(`${h64}.${p64}`), pub, Buffer.from(s64, 'base64url'));
  if (!ok) throw new Error('Bad signature');
  const now = Math.floor(Date.now() / 1000);
  // Accept access tokens (client_id claim) AND id tokens (aud claim). Some apps
  // (e.g. Disability Pathways) send id tokens; both are validly-signed pool JWTs.
  if (payload.token_use !== 'access' && payload.token_use !== 'id') throw new Error('Unexpected token_use');
  if (payload.exp && payload.exp < now - 5)                throw new Error('Token expired');
  const aud = Array.isArray(payload.aud) ? payload.aud[0] : payload.aud;
  const audience = payload.client_id || aud; // access token -> client_id, id token -> aud
  if (audience && !TRUSTED_CLIENT_IDS.has(audience)) throw new Error('Wrong client');
  payload._poolId = pool.poolId; // so the caller can admin-lookup against the right pool
  return payload; // includes sub, username
}

// Look up a user's attributes via the admin API (no user-token scope required).
async function adminGetUserAttrs(username, poolId) {
  const { AdminGetUserCommand } = require('@aws-sdk/client-cognito-identity-provider');
  const res = await cognito.send(new AdminGetUserCommand({ UserPoolId: poolId || USER_POOL_ID, Username: username }));
  const attrs = res.UserAttributes || [];
  const get = (n) => attrs.find(a => a.Name === n)?.Value || '';
  return { email: get('email'), givenName: get('given_name'), familyName: get('family_name') };
}

// Resolve the caller from an access token — works for EVERY sign-in method.
// The identity key is Cognito's Username (what GetUser returns and what the JWT `username`
// claim holds), so storage keys stay consistent between the fast path and the fallback.
async function cognitoGetUser(accessToken) {
  try {
    return await cognitoGetUserViaApi(accessToken);
  } catch (apiErr) {
    // Hosted-UI/Google tokens (or any GetUser failure): verify the JWT ourselves and
    // admin-lookup attributes. verify* throws on a genuinely invalid/expired token → 401.
    let claims;
    try {
      claims = await verifyCognitoAccessToken(accessToken);
    } catch (verifyErr) {
      // DIAGNOSTIC: log WHY a token was rejected — standard claims only, never the token/signature.
      try {
        const p = JSON.parse(Buffer.from((accessToken || '').split('.')[1] || '', 'base64url').toString('utf8'));
        console.warn(`[AUTH-FAIL] reason="${verifyErr && verifyErr.message}" iss=${p.iss} client_id=${p.client_id} aud=${p.aud} token_use=${p.token_use} exp=${p.exp} apiErr="${apiErr && apiErr.message}"`);
      } catch (_) { console.warn(`[AUTH-FAIL] undecodable token; verifyErr="${verifyErr && verifyErr.message}" apiErr="${apiErr && apiErr.message}"`); }
      throw verifyErr;
    }
    const identity = claims.username || claims.sub;
    let attrs = { email: '', givenName: '', familyName: '' };
    try { attrs = await adminGetUserAttrs(identity, claims._poolId); }
    catch (e) { console.warn('[cognitoGetUser] adminGetUser failed for ' + identity + ': ' + (e && e.message)); }
    console.log('[cognitoGetUser] OK via JWT fallback identity=' + identity);
    return { sub: identity, email: attrs.email, givenName: attrs.givenName, familyName: attrs.familyName };
  }
}

// ─── Stripe helpers ───────────────────────────────────────────────────────────
function stripeGetCustomerEmail(customerId, stripeSecret) {
  return new Promise((resolve) => {
    if (!customerId || !stripeSecret) { resolve(''); return; }
    const req = https.request({
      hostname: 'api.stripe.com',
      path: `/v1/customers/${customerId}`,
      method: 'GET',
      headers: { 'Authorization': `Bearer ${stripeSecret}` }
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve((JSON.parse(data).email || '').toLowerCase().trim()); }
        catch(e) { resolve(''); }
      });
    });
    req.on('error', () => resolve(''));
    req.end();
  });
}

// ─── DynamoDB helpers ─────────────────────────────────────────────────────────
async function dbGet(key) {
  const res = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { pk: { S: key } } }));
  return res.Item || null;
}
async function dbPut(key, data) {
  await dynamo.send(new PutItemCommand({
    TableName: TABLE,
    Item: { pk: { S: key }, data: { S: JSON.stringify(data) } }
  }));
}
// ── Sync ownership guard ──────────────────────────────────────────────────────
// The sync endpoints are keyed by a client-supplied id (`sync:<email>` or
// `sync:phone_<digits>`) for historical reasons — existing backups use that
// format, so we must NOT re-key off the Cognito sub or every stored backup
// orphans. Instead: require a bearer token, and prove the supplied id actually
// belongs to that authenticated user. Same guarantee, no orphaning.
// Returns { user } on success, or { error, status } to return to the caller.
async function authorizeSyncOwner(event, claimedId) {
  const token = extractBearer(event);
  if (!token) return { error: 'Sign in required.', status: 401 };
  let user;
  try { user = await cognitoGetUser(token); }
  catch (e) { return { error: 'Invalid token.', status: 401 }; }
  if (!claimedId) return { error: 'cognitoUserId is required.', status: 400 };

  const claim = String(claimedId).trim().toLowerCase();
  const owned = new Set();
  if (user.sub) owned.add(String(user.sub).trim().toLowerCase());
  if (user.email) owned.add(String(user.email).trim().toLowerCase());
  if (user.phoneNumber) {
    const digits = String(user.phoneNumber).replace(/\D/g, '');
    if (digits) owned.add(`phone_${digits}`);
  }
  if (!owned.has(claim)) {
    console.warn('[sync] ownership mismatch — refused');
    return { error: 'You can only access your own backup.', status: 403 };
  }
  return { user };
}

async function dbDelete(key) {
  await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { pk: { S: key } } }));
}
function dbParse(item) {
  if (!item) return null;
  try { return JSON.parse(item.data.S); } catch(e) { return null; }
}

// Privacy-friendly forum display name: "First L." from the user's profile name;
// never the raw email (which would expose Apple relay / phone synthetic addresses).
function forumDisplayName(user, anonymous) {
  if (anonymous) return 'Anonymous';
  const gn = (user.givenName || '').trim();
  const fn = (user.familyName || '').trim();
  if (!gn) return 'A parent';
  const first = gn.charAt(0).toUpperCase() + gn.slice(1);
  return fn ? `${first} ${fn[0].toUpperCase()}.` : first;
}

// Prefer the user's Safe Space community username (set in profile-setup) for
// forum/community posts; fall back to the Cognito "First L." name.
async function communityDisplayName(user, anonymous) {
  if (anonymous) return 'Anonymous';
  try {
    const prof = dbParse(await dbGet(`safespace_profile:${user.sub}`));
    if (prof && prof.username && String(prof.username).trim()) {
      return String(prof.username).trim().slice(0, 40);
    }
  } catch (_) {}
  return forumDisplayName(user, anonymous);
}

// ─── Premium helpers ──────────────────────────────────────────────────────────
async function getPremium(sub) {
  const res = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { pk: { S: `premium:${sub}` } } }));
  return res.Item || null;
}
async function getPremiumPending(email) {
  const res = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { pk: { S: `premium_pending:${email}` } } }));
  return res.Item || null;
}
async function setPremium(sub, email, source, activatedAt, expiresAt) {
  await dynamo.send(new PutItemCommand({
    TableName: TABLE,
    Item: {
      pk: { S: `premium:${sub}` },
      plan: { S: 'premium' },
      source: { S: source },
      email: { S: email },
      activatedAt: { S: activatedAt },
      ...(expiresAt ? { expiresAt: { S: expiresAt } } : {})
    }
  }));
}
async function deletePending(email) {
  await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { pk: { S: `premium_pending:${email}` } } }));
}
async function setPremiumPending(email, sessionId, source, expiresAt) {
  await dynamo.send(new PutItemCommand({
    TableName: TABLE,
    Item: {
      pk: { S: `premium_pending:${email}` },
      plan: { S: 'premium' },
      source: { S: source || 'stripe' },
      sessionId: { S: String(sessionId) },
      activatedAt: { S: new Date().toISOString() },
      ...(expiresAt ? { expiresAt: { S: expiresAt } } : {})
    }
  }));
}

// ─── Progress helpers ─────────────────────────────────────────────────────────
async function getProgress(sub) {
  const item = await dbGet(`progress:${sub}`);
  return dbParse(item);
}
async function setProgress(sub, data) {
  await dbPut(`progress:${sub}`, { ...data, lastSynced: new Date().toISOString() });
}

// ─── Contacts helpers ─────────────────────────────────────────────────────────
const ALLOWED_CONTACT_FIELDS = ['id','name','org','phone','email','category','notes','createdAt'];
function sanitizeContact(c) {
  const out = {};
  ALLOWED_CONTACT_FIELDS.forEach(f => { if (c[f] !== undefined) out[f] = c[f]; });
  return out;
}
async function getContacts(sub) {
  const item = await dbGet(`contacts:${sub}`);
  const data = dbParse(item);
  return Array.isArray(data?.contacts) ? data.contacts : [];
}
async function setContacts(sub, contacts) {
  await dbPut(`contacts:${sub}`, { contacts, updatedAt: new Date().toISOString() });
}

// ─── Document Vault helpers ───────────────────────────────────────────────────
// Metadata stored in DynamoDB: { documents: [{ id, s3Key, fileName, mimeType, uploadedAt, size }] }
async function getDocumentMeta(sub) {
  const item = await dbGet(`documents:${sub}`);
  const data = dbParse(item);
  return Array.isArray(data?.documents) ? data.documents : [];
}
async function setDocumentMeta(sub, documents) {
  await dbPut(`documents:${sub}`, { documents, updatedAt: new Date().toISOString() });
}

// Allowed MIME types for HIPAA-safe document uploads
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain'
];

// Max 16 MB per file
const MAX_FILE_SIZE = 16 * 1024 * 1024;

// ─── Agency data ──────────────────────────────────────────────────────────────
const AGENCY_DATA = {
  'Colorado': [
    { id: 'co_01', category: 'Medicaid', name: 'Colorado PEAK (Medicaid Applications)', org: 'Colorado HCPF', phone: '1-800-221-3943', web: 'https://peak.colorado.gov', notes: 'Apply for Medicaid online through PEAK' },
    { id: 'co_02', category: 'Medicaid', name: 'Health First Colorado Member Contact Center', org: 'Colorado HCPF', phone: '1-800-221-3943', web: 'https://www.healthfirstcolorado.com', notes: 'Main Medicaid member services line' },
    { id: 'co_03', category: 'Waivers', name: "Children's Extensive Support (CES) Waiver", org: 'Colorado HCPF', phone: '303-692-2700', web: 'https://hcpf.colorado.gov/ces', notes: 'For children with significant developmental disabilities' },
    { id: 'co_04', category: 'Waivers', name: 'Supported Living Services (SLS) Waiver', org: 'Colorado HCPF', phone: '303-692-2700', web: 'https://hcpf.colorado.gov/supported-living-services', notes: 'Waiver for adults with intellectual/developmental disabilities' },
    { id: 'co_05', category: 'Disability', name: 'Community Centered Boards (CCBs)', org: 'CDHS', phone: '303-866-7450', web: 'https://cdhs.colorado.gov/community-centered-boards', notes: 'Local entry point for DD services and waiver applications' },
    { id: 'co_06', category: 'Disability', name: 'Colorado Department of Human Services', org: 'CDHS', phone: '303-866-5700', web: 'https://cdhs.colorado.gov/disability-services', notes: 'State disability services office' },
    { id: 'co_07', category: 'SSI', name: 'Social Security Administration', org: 'SSA', phone: '1-800-772-1213', web: 'https://www.ssa.gov', notes: 'Apply for SSI disability benefits' },
    { id: 'co_08', category: 'Autism Support', name: 'Autism Society of Colorado', org: 'ASC', phone: '720-214-9360', web: 'https://autismcolorado.org', notes: 'Local advocacy, resources, and family support' },
    { id: 'co_09', category: 'Appeals', name: 'Colorado Office of Administrative Courts', org: 'OAC', phone: '303-866-2000', web: 'https://oac.colorado.gov', notes: 'File Medicaid and waiver appeals here' }
  ],
  'California': [
    { id: 'ca_01', category: 'Medicaid', name: 'Medi-Cal (California Medicaid)', org: 'DHCS', phone: '1-800-541-5555', web: 'https://www.dhcs.ca.gov/medi-cal', notes: 'Apply online at BenefitsCal.com' },
    { id: 'ca_02', category: 'Waivers', name: 'HCBS Waiver', org: 'DHCS', phone: '916-552-9105', web: 'https://www.dhcs.ca.gov/services/medi-cal/Pages/HCBS.aspx', notes: 'Main waiver program for disability services' },
    { id: 'ca_03', category: 'Disability', name: 'Regional Center (find yours by ZIP)', org: 'DDS', phone: '916-654-1987', web: 'https://www.dds.ca.gov/rc/rcs-by-county', notes: 'Your local Regional Center is the entry point for all DD services' },
    { id: 'ca_04', category: 'SSI', name: 'Social Security Administration', org: 'SSA', phone: '1-800-772-1213', web: 'https://www.ssa.gov', notes: 'Apply for SSI and disability benefits' },
    { id: 'ca_05', category: 'Autism Support', name: 'Autism Society of California', org: 'ASC', phone: '916-364-9999', web: 'https://www.autismsocietyca.org', notes: 'Statewide advocacy and family resources' }
  ],
  'Texas': [
    { id: 'tx_01', category: 'Medicaid', name: 'Texas Medicaid (TMHP)', org: 'HHSC', phone: '1-800-252-8263', web: 'https://www.tmhp.com', notes: 'Texas Medicaid and Healthcare Partnership' },
    { id: 'tx_02', category: 'Waivers', name: 'HCS Waiver', org: 'HHSC', phone: '512-438-3011', web: 'https://www.hhs.texas.gov/hcs', notes: 'Main DD waiver — apply through local LIDDA' },
    { id: 'tx_03', category: 'Waivers', name: 'Texas Home Living (TxHmL) Waiver', org: 'HHSC', phone: '512-438-3011', web: 'https://www.hhs.texas.gov/txhml', notes: 'For individuals living at home with family' },
    { id: 'tx_04', category: 'Disability', name: 'Local IDD Authority (LIDDA)', org: 'HHSC', phone: '512-438-5055', web: 'https://www.hhs.texas.gov/about-hhs/find-us/local-intellectual-developmental-disability-authorities', notes: 'Entry point for waiver applications in Texas' },
    { id: 'tx_05', category: 'SSI', name: 'Social Security Administration', org: 'SSA', phone: '1-800-772-1213', web: 'https://www.ssa.gov', notes: 'Apply for SSI and disability benefits' },
    { id: 'tx_06', category: 'Autism Support', name: 'Autism Society of Texas', org: 'AST', phone: '512-479-4199', web: 'https://www.autismsocietytx.org', notes: 'Statewide advocacy and family resources' }
  ],
  'Florida': [
    { id: 'fl_01', category: 'Medicaid', name: 'Florida Medicaid', org: 'AHCA', phone: '1-877-254-1055', web: 'https://ahca.myflorida.com', notes: 'Apply through ACCESS Florida' },
    { id: 'fl_02', category: 'Waivers', name: 'iBudget Waiver', org: 'APD', phone: '888-636-4273', web: 'https://apd.myflorida.com/waiver', notes: 'Main waiver for individuals with DD in FL' },
    { id: 'fl_03', category: 'Disability', name: 'Agency for Persons with Disabilities (APD)', org: 'APD', phone: '888-636-4273', web: 'https://apd.myflorida.com', notes: 'Main state agency — apply for waiver here' },
    { id: 'fl_04', category: 'SSI', name: 'Social Security Administration', org: 'SSA', phone: '1-800-772-1213', web: 'https://www.ssa.gov', notes: 'Apply for SSI and disability benefits' },
    { id: 'fl_05', category: 'Autism Support', name: 'Autism Society of Florida', org: 'ASF', phone: '904-723-0460', web: 'https://www.autismsocietyoffl.org', notes: 'Statewide advocacy and resources' }
  ],
  'default': [
    { id: 'def_01', category: 'Medicaid', name: 'Medicaid.gov — Find Your State', org: 'CMS', phone: '1-877-267-2323', web: 'https://www.medicaid.gov/about-us/contact-us/index.html', notes: 'Find your state Medicaid office' },
    { id: 'def_02', category: 'Waivers', name: 'HCBS Waivers — Find Your State', org: 'CMS', phone: '1-877-267-2323', web: 'https://www.medicaid.gov/medicaid/home-community-based-services/index.html', notes: 'Federal resource for all state HCBS waivers' },
    { id: 'def_03', category: 'SSI', name: 'Social Security Administration', org: 'SSA', phone: '1-800-772-1213', web: 'https://www.ssa.gov', notes: 'Apply for SSI and disability benefits' },
    { id: 'def_04', category: 'Autism Support', name: 'Autism Society of America', org: 'ASA', phone: '1-800-328-8476', web: 'https://www.autism-society.org', notes: 'Find your local chapter and statewide resources' },
    { id: 'def_05', category: 'Autism Support', name: 'Autism Speaks Resource Guide', org: 'Autism Speaks', phone: '888-288-4762', web: 'https://www.autismspeaks.org/resource-guide', notes: 'Search for state-specific services and providers' }
  ]
};

// ─── CORS / response helpers ──────────────────────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS'
};

function respond(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...CORS, ...extraHeaders },
    body: JSON.stringify(body)
  };
}

function extractBearer(event) {
  const h = event.headers?.Authorization || event.headers?.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

// ─── Anthropic (Provider Translator AI) ─────────────────────────────────────────
const ANTHROPIC_MODEL = 'claude-haiku-4-5-20251001'; // cheap, fast, supports vision (OCR)

const TRANSLATE_SYSTEM =
  'You help parents of autistic and disabled children understand medical and clinical language. ' +
  'Rewrite the text the parent gives you in plain, everyday English that a non-medical parent can understand. ' +
  'Stay accurate — do not add diagnoses, advice, or facts that are not in the original text. ' +
  'Define any jargon in parentheses right after the term. Keep a calm, warm, supportive tone. ' +
  'Use short paragraphs or bullet points. Do not add a disclaimer — the app already shows one.';

const DECODE_SYSTEM =
  'You help parents of autistic and disabled children understand what a provider likely meant by a ' +
  'confusing, clinical, or worrying quote from a note, email, or report. Explain, in warm plain English: ' +
  "(1) what the phrase means, (2) the likely clinical intent or context behind it, and (3) whether it's " +
  'typically routine documentation language or something worth following up on. Be honest and non-alarmist. ' +
  'Do not diagnose or give medical advice. Do not add a disclaimer — the app already shows one.';

// Detect image media type from the leading bytes of a base64 string (Anthropic requires it).
function detectImageMediaType(b64) {
  if (!b64) return 'image/jpeg';
  if (b64.startsWith('/9j/'))        return 'image/jpeg';
  if (b64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (b64.startsWith('R0lGOD'))      return 'image/gif';
  if (b64.startsWith('UklGR'))       return 'image/webp';
  return 'image/jpeg';
}

// Call the Anthropic Messages API. Rejects with Error('NO_API_KEY') if the key is not configured.
// Pass `tools` (e.g. the web_search server tool) to let Claude check live sources.
// ── Strip structured identifiers before family text leaves for the AI API ─────
// Data minimization / defense-in-depth. Catches STRUCTURED identifiers only —
// it cannot reliably remove names, and it cannot touch the OCR image path
// (reading the document is the whole point there). Dates are deliberately kept:
// "denied on 3/4/2026" is clinically meaningful and a DOB is indistinguishable
// from an appointment date by regex. The in-app consent prompt is what tells
// parents they may remove their child's name first.
function deidentify(text) {
  if (!text) return text;
  return String(text)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email removed]')
    .replace(/(?:\+?1[-. ]?)?\(?\b\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}\b/g, '[phone removed]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[ssn removed]')
    .replace(/\b(?:MRN|Medical Record(?:\s*Number)?|Member(?:\s*ID)?|Policy|Case)\s*#?:?\s*[A-Z0-9-]{4,}/gi, '[record number removed]')
    .replace(/\b\d{7,}\b/g, '[number removed]')
    .replace(/\bhttps?:\/\/\S+/gi, '[link removed]');
}

function callAnthropic({ system, messages, maxTokens = 1024, model = ANTHROPIC_MODEL, tools }) {
  return new Promise((resolve, reject) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return reject(new Error('NO_API_KEY'));
    const payload = JSON.stringify({ model, max_tokens: maxTokens, ...(system ? { system } : {}), ...(tools ? { tools } : {}), messages });
    const req = https.request({
      hostname: 'api.anthropic.com',
      path: '/v1/messages',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(data); } catch (_) {}
        if (res.statusCode !== 200) return reject(new Error(parsed?.error?.message || `Anthropic ${res.statusCode}`));
        const text = (parsed.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        resolve(text);
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// ─── Policy Watch ───────────────────────────────────────────────────────────────
// A lightweight monitor that checks public-benefit policy for the beta states and
// records a "last verified" status the app can display. It FLAGS possible changes
// for founder review — it never silently rewrites benefits guidance.
const POLICY_STATES = ['Texas', 'Colorado', 'Virginia', 'Delaware'];
const POLICY_TOPICS = [
  { id: 'medicaid', label: 'Medicaid & disability eligibility', query: 'Medicaid disability-based eligibility, income rules, and application process changes' },
  { id: 'waivers',  label: 'Medicaid waivers (HCBS)',           query: 'Medicaid HCBS waiver program eligibility, waitlist, and services changes' },
  { id: 'iep',      label: 'IEP & special education rights',    query: 'IDEA special education / IEP procedural rights changes' },
];

async function checkOneTopic(topic) {
  const prompt =
    `You monitor U.S. public-benefit policy for families of children with disabilities. ` +
    `Check for any RECENT or PENDING changes (roughly the last 60 days) to ${topic.query} in these states: ${POLICY_STATES.join(', ')}. ` +
    `Prefer official sources (Medicaid.gov, state HHS/Medicaid sites, ed.gov). ` +
    `Respond with ONLY strict JSON: {"status":"current"|"update_flagged","note":"one short plain-language sentence for parents, or empty string"}. ` +
    `Only flag a change if it is real and verifiable. When unsure, use "current" with an empty note.`;
  // Try with live web search first; fall back to a knowledge-based check if the
  // web_search tool isn't enabled on the account.
  let out;
  try {
    out = await callAnthropic({
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 700,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
    });
  } catch (e) {
    out = await callAnthropic({ messages: [{ role: 'user', content: prompt }], maxTokens: 500 });
  }
  let status = 'current', note = '';
  const m = out && out.match(/\{[\s\S]*\}/);
  if (m) {
    try { const p = JSON.parse(m[0]); if (p.status) status = p.status; if (p.note) note = String(p.note).slice(0, 240); } catch (_) {}
  }
  return { status, note };
}

async function runPolicyCheck() {
  const nowIso = new Date().toISOString();
  const prev = dbParse(await dbGet('policy_status')) || { items: [] };
  const byId = {}; (prev.items || []).forEach(i => { byId[i.id] = i; });
  // Check all topics in parallel to stay within the function timeout.
  const results = await Promise.all(POLICY_TOPICS.map(async (t) => {
    try { return { t, res: await checkOneTopic(t) }; }
    catch (e) {
      console.error('policy check failed:', t.id, e?.message);
      return { t, res: { status: byId[t.id]?.status || 'current', note: byId[t.id]?.note || '' } };
    }
  }));
  const items = results.map(({ t, res }) => ({
    id: t.id, label: t.label, states: POLICY_STATES,
    status: res.status, note: res.note, lastCheckedAt: nowIso,
    // Flagged notes are AI-generated — the founder must approve them before
    // families ever see the specific claim. 'current' items need no review.
    reviewed: res.status !== 'update_flagged',
  }));
  await dbPut('policy_status', { items, lastRunAt: nowIso });
  // Email the founder only NEWLY flagged changes — items that were not already
  // flagged on the previous run. Prevents duplicate emails from retries and
  // avoids re-nagging about the same unresolved flag every week.
  const flagged = items.filter(i =>
    i.status === 'update_flagged' && i.note && byId[i.id]?.status !== 'update_flagged'
  );
  if (flagged.length) {
    try {
      const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
      const ses = new SESClient({ region: 'us-east-1' });
      await ses.send(new SendEmailCommand({
        Source: 'contact@autismpathways.app',
        Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
        Message: {
          Subject: { Data: `🛡️ Policy Watch flagged ${flagged.length} possible update(s) to review` },
          Body: { Text: { Data: [
            'Policy Watch flagged possible policy changes. These are NOT shown to families until you approve them.',
            '',
            ...flagged.map(f => `• ${f.label}: ${f.note}`),
            '',
            'Verify against the official source, then publish with:',
            'POST /api/admin/policy/note { id, status: "update_flagged", note }  (or clear with status:"current", note:"")',
          ].join('\n') } },
        },
      }));
    } catch (e) { console.error('policy flag email failed:', e?.message); }
  }
  return { items, lastRunAt: nowIso };
}

// ─── Weekly Safe Space prompt push ──────────────────────────────────────────
// Mirrors the client rotation in app/safe-space/index.tsx: 7 prompts indexed by
// the week number, so the server and app always agree on which prompt is live.
// Fired by a weekly EventBridge rule whose constant input is { "weeklyPrompt": true }.
const COMMUNITY_PROMPTS = [
  'What is one thing you wish other parents knew about being a special needs parent?',
  "What's one thing you'd love the community's advice on — toileting, school, therapy?",
  'What is something we should celebrate that your child did this week?',
  'Tell us about you and your family.',
  'What has been the most difficult challenge this week?',
  "Looking back, what's one thing you'd tell yourself after your child's diagnosis?",
  'What is one phrase or piece of advice from this journey that could help other parents?',
];
function currentWeeklyPromptIndex() {
  const week = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));
  return week % COMMUNITY_PROMPTS.length;
}

async function sendWeeklyPromptPush() {
  const idx = currentWeeklyPromptIndex();
  const promptId = `weekly_${idx}`;
  const prompt = COMMUNITY_PROMPTS[idx];

  // Collect every registered push token (pk begins_with 'push_token:').
  const tokens = [];
  let ExclusiveStartKey;
  do {
    const page = await dynamo.send(new ScanCommand({
      TableName: TABLE,
      FilterExpression: 'begins_with(pk, :p)',
      ExpressionAttributeValues: { ':p': { S: 'push_token:' } },
      ProjectionExpression: '#d',
      ExpressionAttributeNames: { '#d': 'data' },
      ExclusiveStartKey,
    }));
    for (const item of page.Items || []) {
      try {
        const d = JSON.parse(item.data?.S || '{}');
        if (d.token) tokens.push(d.token);
      } catch (_) {}
    }
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  // One device can be registered under several identities (reinstalls, multiple
  // devices, TestFlight + App Store), which would send it duplicate pushes.
  // Dedupe by token value so every device gets exactly one.
  const uniqueTokens = [...new Set(tokens)];
  if (uniqueTokens.length === 0) return { sent: 0, promptId };

  // Expo accepts up to 100 messages per request.
  // `sent` = handed to Expo. `accepted`/`rejected` = what Expo actually said, so a
  // silent delivery failure (bad credentials, dead tokens) shows up in the logs.
  let sent = 0, accepted = 0, rejected = 0;
  const errorCounts = {};
  for (let i = 0; i < uniqueTokens.length; i += 100) {
    const batch = uniqueTokens.slice(i, i + 100).map((to) => ({
      to,
      title: "This week's Safe Space prompt 💜",
      body: 'A new community prompt is live. Come share when you have a moment.',
      data: { type: 'weekly_prompt', promptId, prompt },
      sound: 'default',
    }));
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(batch),
      });
      const json = await res.json().catch(() => ({}));
      sent += batch.length;
      if (Array.isArray(json?.data)) {
        for (const t of json.data) {
          if (t?.status === 'ok') accepted++;
          else {
            rejected++;
            const k = t?.details?.error || t?.message || 'unknown';
            errorCounts[k] = (errorCounts[k] || 0) + 1;
          }
        }
      } else {
        // Request-level failure: Expo rejected the whole batch.
        rejected += batch.length;
        const k = `http_${res.status}:${(json?.errors?.[0]?.code || json?.errors?.[0]?.message || 'no_ticket_data')}`;
        errorCounts[k] = (errorCounts[k] || 0) + batch.length;
      }
    } catch (e) {
      console.error('[WeeklyPush] batch failed:', e?.message);
      rejected += batch.length;
      errorCounts.request_failed = (errorCounts.request_failed || 0) + batch.length;
    }
  }
  if (rejected > 0) console.warn('[WeeklyPush] Expo rejected some pushes:', JSON.stringify(errorCounts));
  return { sent, accepted, rejected, errorCounts, promptId };
}

// ─── Lambda handler ───────────────────────────────────────────────────────────
exports.handler = async (event) => {
  // Scheduled EventBridge runs. The weekly-prompt rule passes { weeklyPrompt: true };
  // everything else scheduled falls through to the Policy Watch check.
  if (event && (event.source === 'aws.events' || event['detail-type'] === 'Scheduled Event' || event.policyCheck === true || event.weeklyPrompt === true)) {
    if (event.weeklyPrompt === true) {
      try { const r = await sendWeeklyPromptPush(); console.log('Weekly prompt push complete:', JSON.stringify(r)); return { ok: true, ...r }; }
      catch (e) { console.error('Weekly prompt push failed:', e?.message); return { ok: false }; }
    }
    try { const r = await runPolicyCheck(); console.log('Policy check complete:', r.lastRunAt); return { ok: true, lastRunAt: r.lastRunAt }; }
    catch (e) { console.error('Scheduled policy check failed:', e?.message); return { ok: false }; }
  }

  const method = (event.httpMethod || event.requestContext?.http?.method || '').toUpperCase();
  const path   = (event.path || event.rawPath || '').replace(/\/+$/, '') || '/';
  console.log('PATH:', path, 'METHOD:', method);

  if (method === 'OPTIONS') return respond(200, {});

  // ── Auth: Login ─────────────────────────────────────────────────────────────
  if (path === '/api/auth/login' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { email, password } = body;
    if (!email || !password) return respond(400, { error: 'Email and password required.' });
    try {
      const result = await cognito.send(new InitiateAuthCommand({
        ClientId: '1pude0u2krj3qbt48ij0igooeb',
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: email, PASSWORD: password }
      }));
      return respond(200, {
        token: result.AuthenticationResult.AccessToken,
        idToken: result.AuthenticationResult.IdToken,
        refreshToken: result.AuthenticationResult.RefreshToken
      });
    } catch(e) {
      console.error('Cognito auth error:', e);
      return respond(403, { error: 'Invalid email or password.' });
    }
  }

  // ── Auth: Refresh access token (keeps provider portal sessions alive) ────────
  if (path === '/api/auth/refresh' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const refreshToken = body.refreshToken || '';
    if (!refreshToken) return respond(400, { error: 'Missing refresh token.' });
    try {
      const result = await cognito.send(new InitiateAuthCommand({
        ClientId: '1pude0u2krj3qbt48ij0igooeb',
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        AuthParameters: { REFRESH_TOKEN: refreshToken },
      }));
      return respond(200, {
        token: result.AuthenticationResult.AccessToken,
        idToken: result.AuthenticationResult.IdToken,
      });
    } catch(e) {
      console.warn('refresh:', e?.name, e?.message);
      return respond(401, { error: 'Session expired. Please sign in again.' });
    }
  }

  // ── Auth: Sign up (email + password) — used by the provider web portal ────────
  if (path === '/api/auth/signup' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const firstName = (body.firstName || '').trim();
    const lastName = (body.lastName || '').trim();
    if (!email || !password) return respond(400, { error: 'Email and password are required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return respond(400, { error: 'Please enter a valid email address.' });
    const pwOk = password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);
    if (!pwOk) return respond(400, { error: 'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.' });
    const { AdminCreateUserCommand, AdminSetUserPasswordCommand, AdminDeleteUserCommand, ListUsersCommand } = require('@aws-sdk/client-cognito-identity-provider');
    try {
      const listRes = await cognito.send(new ListUsersCommand({ UserPoolId: USER_POOL_ID, Filter: `email = "${email}"` }));
      if ((listRes.Users || []).length > 0) return respond(409, { error: 'An account with this email already exists. Please sign in.' });
      const userAttrs = [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
      ];
      if (firstName) userAttrs.push({ Name: 'given_name', Value: firstName });
      if (lastName)  userAttrs.push({ Name: 'family_name', Value: lastName });
      await cognito.send(new AdminCreateUserCommand({ UserPoolId: USER_POOL_ID, Username: email, UserAttributes: userAttrs, MessageAction: 'SUPPRESS' }));
      try {
        await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId: USER_POOL_ID, Username: email, Password: password, Permanent: true }));
      } catch (pwErr) {
        // Never leave an orphaned FORCE_CHANGE_PASSWORD account behind if the password is rejected
        try { await cognito.send(new AdminDeleteUserCommand({ UserPoolId: USER_POOL_ID, Username: email })); } catch (_) {}
        throw pwErr;
      }
      const authRes = await cognito.send(new InitiateAuthCommand({
        ClientId: APP_CLIENT_ID,
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: email, PASSWORD: password },
      }));
      return respond(201, {
        token: authRes.AuthenticationResult.AccessToken,
        idToken: authRes.AuthenticationResult.IdToken,
        refreshToken: authRes.AuthenticationResult.RefreshToken,
      });
    } catch(e) {
      console.error('signup error:', e?.name, e?.message);
      if (e.name === 'InvalidPasswordException') return respond(400, { error: 'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.' });
      if (e.name === 'UsernameExistsException') return respond(409, { error: 'An account with this email already exists. Please sign in.' });
      return respond(500, { error: 'Could not create your account. Please try again.' });
    }
  }

  // ── Auth: Forgot password (provider portal) — send a reset code by email ─────
  if (path === '/api/auth/forgot-password' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const email = (body.email || '').trim().toLowerCase();
    if (!email) return respond(400, { error: 'Email is required.' });
    const { ForgotPasswordCommand } = require('@aws-sdk/client-cognito-identity-provider');
    try {
      await cognito.send(new ForgotPasswordCommand({ ClientId: '1pude0u2krj3qbt48ij0igooeb', Username: email }));
    } catch(e) {
      // Never reveal whether an account exists (avoid user enumeration). A real
      // account still gets its code; an unknown email silently no-ops.
      console.warn('forgot-password:', e?.name, e?.message);
      if (e.name === 'LimitExceededException') return respond(429, { error: 'Too many attempts. Please wait a bit and try again.' });
    }
    return respond(200, { ok: true });
  }

  // ── Auth: Confirm forgot password — set a new password with the emailed code ─
  if (path === '/api/auth/confirm-forgot-password' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim();
    const password = body.password || '';
    if (!email || !code || !password) return respond(400, { error: 'Email, code, and new password are required.' });
    if (password.length < 8) return respond(400, { error: 'Password must be at least 8 characters.' });
    const { ConfirmForgotPasswordCommand } = require('@aws-sdk/client-cognito-identity-provider');
    try {
      await cognito.send(new ConfirmForgotPasswordCommand({
        ClientId: '1pude0u2krj3qbt48ij0igooeb',
        Username: email,
        ConfirmationCode: code,
        Password: password,
      }));
      return respond(200, { ok: true });
    } catch(e) {
      console.warn('confirm-forgot-password:', e?.name, e?.message);
      if (e.name === 'CodeMismatchException') return respond(400, { error: 'That code is not correct. Please double-check and try again.' });
      if (e.name === 'ExpiredCodeException') return respond(400, { error: 'That code has expired. Please request a new one.' });
      if (e.name === 'InvalidPasswordException') return respond(400, { error: 'Please use at least 8 characters with a mix of letters and numbers.' });
      if (e.name === 'LimitExceededException') return respond(429, { error: 'Too many attempts. Please wait a bit and try again.' });
      return respond(400, { error: 'Could not reset your password. Please request a new code and try again.' });
    }
  }

  // ── Auth: Change password (signed-in provider, no email needed) ──────────────
  if (path === '/api/auth/change-password' && method === 'POST') {
    const auth = event.headers?.authorization || event.headers?.Authorization || '';
    const accessToken = auth.replace(/^Bearer\s+/i, '').trim();
    if (!accessToken) return respond(401, { error: 'Please sign in again.' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const oldPassword = body.oldPassword || '';
    const newPassword = body.newPassword || '';
    if (!oldPassword || !newPassword) return respond(400, { error: 'Your current and new password are both required.' });
    const pwOk = newPassword.length >= 8 && /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) && /[0-9]/.test(newPassword) && /[^A-Za-z0-9]/.test(newPassword);
    if (!pwOk) return respond(400, { error: 'New password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.' });
    const { ChangePasswordCommand } = require('@aws-sdk/client-cognito-identity-provider');
    try {
      await cognito.send(new ChangePasswordCommand({ AccessToken: accessToken, PreviousPassword: oldPassword, ProposedPassword: newPassword }));
      return respond(200, { ok: true });
    } catch(e) {
      console.warn('change-password:', e?.name, e?.message);
      if (e.name === 'NotAuthorizedException') return respond(400, { error: 'Your current password is not correct.' });
      if (e.name === 'InvalidPasswordException') return respond(400, { error: 'New password must include an uppercase letter, a lowercase letter, a number, and a symbol.' });
      if (e.name === 'LimitExceededException') return respond(429, { error: 'Too many attempts. Please wait a bit and try again.' });
      return respond(400, { error: 'Could not change your password. Please try again.' });
    }
  }

  // ── Family Navigation request ────────────────────────────────────────────────
  // Free 1:1 guidance from Jessie & Marshall Fielding under Violet Bridge Foundation.
  // A family fills out the in-app form; we email both of them so either can follow up.
  // No auth: families may not be signed in, and this is a public "reach out" form.
  if (path === '/api/family-navigation' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const s = (v, max) => (v == null ? '' : String(v)).trim().slice(0, max);
    const name = s(body.name, 120);
    const email = s(body.email, 160);
    const phone = s(body.phone, 40);
    const state = s(body.state, 80);
    const county = s(body.county, 120);
    const topic = s(body.topic, 300);
    const notes = s(body.notes, 2000);
    const format = s(body.format, 40);
    if (!email && !phone) return respond(400, { error: 'Please share an email or phone number so we can reach you.' });
    const RECIPIENTS = ['jfielding@violetbridgefoundation.org', 'mfielding@violetbridgefoundation.org'];
    const location = [county, state].filter(Boolean).join(', ');
    const lines = [
      'A family requested Family Navigation (free 1:1 guidance) through the app.',
      '',
      `Name: ${name || '(not given)'}`,
      `Email: ${email || '(not given)'}`,
      `Phone: ${phone || '(not given)'}`,
      `Location: ${location || '(not given)'}`,
      `Preferred contact: ${format || '(not given)'}`,
      '',
      'What they would like help with:',
      topic || '(not specified)',
      ...(notes ? ['', 'Additional notes:', notes] : []),
      '',
      email ? 'Reply directly to this email to reach the family.' : 'No email given — use the phone number above.',
    ];
    try {
      const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
      const ses = new SESClient({ region: 'us-east-1' });
      const params = {
        Source: 'Autism Pathways <contact@autismpathways.app>',
        Destination: { ToAddresses: RECIPIENTS },
        Message: {
          Subject: { Data: `Family Navigation request${name ? ' — ' + name : ''}` },
          Body: { Text: { Data: lines.join('\n') } },
        },
      };
      if (email) params.ReplyToAddresses = [email];
      await ses.send(new SendEmailCommand(params));
      return respond(200, { ok: true });
    } catch (e) {
      console.error('family-navigation email failed:', e?.name, e?.message);
      return respond(500, { error: 'Could not send your request. Please try again in a moment.' });
    }
  }

  // ── Email updates consent ─────────────────────────────────────────────────────
  // A user opted in to email updates in the app. We store the address + chosen
  // topics here so there is an actual, exportable list (the in-app consent is
  // otherwise local-only). No child data is ever included. No auth: the user is
  // explicitly providing their own address with consent.
  if (path === '/api/email-consent' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const email = (body.email || '').toString().trim().toLowerCase().slice(0, 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respond(400, { error: 'A valid email is required.' });
    const topics = Array.isArray(body.topics) ? body.topics.map(t => String(t).slice(0, 40)).slice(0, 20) : [];
    const source = (body.source || '').toString().slice(0, 30);
    const appName = (body.appName || 'Autism Pathways').toString().slice(0, 40);
    try {
      const key = 'email_subscribers';
      const data = dbParse(await dbGet(key)) || { subscribers: [] };
      const now = new Date().toISOString();
      const existing = data.subscribers.find(s => s.email === email);
      if (existing) {
        existing.topics = topics;
        existing.appName = appName;
        if (source) existing.source = source;
        existing.updatedAt = now;
      } else {
        data.subscribers.unshift({ email, topics, source, appName, consentedAt: now });
      }
      if (data.subscribers.length > 100000) data.subscribers.splice(100000);
      await dbPut(key, data);
      return respond(200, { ok: true });
    } catch (e) {
      console.error('email-consent error:', e?.message);
      return respond(500, { error: 'Could not save your preference. Please try again.' });
    }
  }

  // ── Auth: Me ─────────────────────────────────────────────────────────────────
  if (path === '/api/me' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'No token provided.' });
    let user;
    try { user = await cognitoGetUser(token); }
    catch(e) { return respond(401, { error: 'Invalid or expired token.' }); }

    let isPremium = false, premiumSince = null;
    try {
      let record = await getPremium(user.sub);
      if (record) {
        const exp = record.expiresAt?.S;
        if (exp && new Date(exp).getTime() < Date.now()) {
          // Expired promo/trial — clear it so the user reverts to free.
          await dbDelete(`premium:${user.sub}`);
        } else {
          isPremium    = true;
          premiumSince = record.activatedAt?.S || null;
        }
      } else {
        const pending = await getPremiumPending(user.email);
        if (pending) {
          const exp = pending.expiresAt?.S;
          if (!exp || new Date(exp).getTime() > Date.now()) {
            await setPremium(user.sub, user.email, pending.source?.S || 'stripe', pending.activatedAt?.S || new Date().toISOString(), exp);
            isPremium    = true;
            premiumSince = pending.activatedAt?.S || null;
          }
          await deletePending(user.email);
        }
      }
    } catch(e) { console.error('DB error in /api/me:', e); }

    return respond(200, { sub: user.sub, email: user.email, isPremium, premiumSince });
  }

  // ── Progress sync ─────────────────────────────────────────────────────────────
  if (path === '/api/sync-progress' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'No token.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    try { return respond(200, await getProgress(user.sub) || {}); }
    catch(e) { return respond(200, {}); }
  }

  if (path === '/api/sync-progress' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'No token.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    try {
      await setProgress(user.sub, JSON.parse(event.body || '{}'));
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not save progress.' }); }
  }

  // ── Contacts ──────────────────────────────────────────────────────────────────
  if (path === '/api/contacts' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }
    try { return respond(200, { contacts: await getContacts(user.sub) }); }
    catch(e) { return respond(200, { contacts: [] }); }
  }

  if (path === '/api/contacts' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    if (!Array.isArray(body.contacts)) return respond(400, { error: 'contacts must be an array' });
    if (body.contacts.length > 200) return respond(400, { error: 'Contact limit reached' });
    try {
      await setContacts(user.sub, body.contacts.map(sanitizeContact));
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not save contacts.' }); }
  }

  // ── Agency contacts ───────────────────────────────────────────────────────────
  if (path === '/api/agency-contacts' && method === 'GET') {
    const state = (event.queryStringParameters?.state || '').trim();
    return respond(200, { state: state || 'General', agencies: AGENCY_DATA[state] || AGENCY_DATA['default'] });
  }

  // ── Document Vault: list documents ────────────────────────────────────────────
  // GET /api/documents
  // Returns the user's document metadata list (no file bytes, no S3 URLs yet)
  if (path === '/api/documents' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }
    try {
      const documents = await getDocumentMeta(user.sub);
      return respond(200, { documents });
    } catch(e) {
      console.error('Error listing documents:', e);
      return respond(500, { error: 'Could not retrieve documents.' });
    }
  }

  // ── Document Vault: request upload URL ────────────────────────────────────────
  // POST /api/documents/upload-url
  // Body: { docId, fileName, mimeType, fileSize }
  // Returns: { uploadUrl, s3Key } — client uploads directly to S3 using uploadUrl (PUT)
  if (path === '/api/documents/upload-url' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }

    // Premium check — document upload is a premium feature
    const premiumRecord = await getPremium(user.sub);
    if (!premiumRecord) return respond(403, { error: 'Premium required to upload documents.' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }

    const { docId, fileName, mimeType, fileSize } = body;
    if (!docId || !fileName || !mimeType) return respond(400, { error: 'docId, fileName, and mimeType are required.' });
    if (!ALLOWED_MIME_TYPES.includes(mimeType)) return respond(400, { error: 'File type not allowed.' });
    if (fileSize && fileSize > MAX_FILE_SIZE) return respond(400, { error: 'File exceeds 16 MB limit.' });

    // S3 key: scoped to user sub so users can only access their own files
    const s3Key = `documents/${user.sub}/${docId}/${encodeURIComponent(fileName)}`;

    try {
      const uploadUrl = await getSignedUrl(
        s3,
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: s3Key,
          ContentType: mimeType,
          // Server-side encryption enforced at bucket level, but set explicitly here too
          ServerSideEncryption: 'AES256',
          // Tag for HIPAA audit trail
          Tagging: `userId=${user.sub}&docId=${docId}`
        }),
        { expiresIn: 300 } // 5 minutes to complete the upload
      );

      // Save/update document metadata in DynamoDB
      const documents = await getDocumentMeta(user.sub);
      const existingIdx = documents.findIndex(d => d.docId === docId);
      const docMeta = {
        docId,
        s3Key,
        fileName,
        mimeType,
        fileSize: fileSize || null,
        uploadedAt: new Date().toISOString()
      };
      if (existingIdx >= 0) {
        documents[existingIdx] = docMeta;
      } else {
        documents.push(docMeta);
      }
      await setDocumentMeta(user.sub, documents);

      return respond(200, { uploadUrl, s3Key });
    } catch(e) {
      console.error('Error generating upload URL:', e);
      return respond(500, { error: 'Could not generate upload URL.' });
    }
  }

  // ── Document Vault: request download URL ──────────────────────────────────────
  // POST /api/documents/download-url
  // Body: { docId }
  // Returns: { downloadUrl } — pre-signed GET URL, expires in 15 minutes
  if (path === '/api/documents/download-url' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { docId } = body;
    if (!docId) return respond(400, { error: 'docId is required.' });

    try {
      const documents = await getDocumentMeta(user.sub);
      const doc = documents.find(d => d.docId === docId);
      if (!doc) return respond(404, { error: 'Document not found.' });

      const downloadUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({
          Bucket: BUCKET,
          Key: doc.s3Key,
          ResponseContentDisposition: `attachment; filename="${doc.fileName}"`
        }),
        { expiresIn: 900 } // 15 minutes
      );

      return respond(200, { downloadUrl, fileName: doc.fileName, mimeType: doc.mimeType });
    } catch(e) {
      console.error('Error generating download URL:', e);
      return respond(500, { error: 'Could not generate download URL.' });
    }
  }

  // ── Document Vault: delete document ──────────────────────────────────────────
  // DELETE /api/documents/:docId  (or POST /api/documents/delete with body { docId })
  if (path === '/api/documents/delete' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { docId } = body;
    if (!docId) return respond(400, { error: 'docId is required.' });

    try {
      const documents = await getDocumentMeta(user.sub);
      const doc = documents.find(d => d.docId === docId);
      if (!doc) return respond(404, { error: 'Document not found.' });

      // Delete from S3
      await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: doc.s3Key }));

      // Remove from DynamoDB metadata
      const updated = documents.filter(d => d.docId !== docId);
      await setDocumentMeta(user.sub, updated);

      return respond(200, { success: true });
    } catch(e) {
      console.error('Error deleting document:', e);
      return respond(500, { error: 'Could not delete document.' });
    }
  }

  // ── Stripe webhook ────────────────────────────────────────────────────────────
  if (path === '/api/stripe-webhook' && method === 'POST') {
    const secrets = await getSecrets();
    const sig = event.headers?.['stripe-signature'] || event.headers?.['Stripe-Signature'];

    let stripeEvent;
    try {
      const stripe = require('/opt/nodejs/node_modules/stripe')(secrets.stripeSecret);
      stripeEvent = stripe.webhooks.constructEvent(
        Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8'),
        sig,
        secrets.webhookSecret
      );
    } catch(e) {
      console.error('Stripe signature failed:', e.message);
      return respond(400, { error: e.message });
    }

    console.log('Stripe event type:', stripeEvent.type);

    if (stripeEvent.type === 'checkout.session.completed') {
      const session = stripeEvent.data.object;
      let email = (session.customer_details?.email || session.customer_email || '').toLowerCase().trim();
      if (!email && session.customer) {
        email = await stripeGetCustomerEmail(session.customer, secrets.stripeSecret);
      }
      if (email) {
        try { await setPremiumPending(email, session.id); }
        catch(e) { console.error('DB error in checkout webhook:', e); }
      }
    }

    if (stripeEvent.type === 'customer.subscription.created') {
      const sub = stripeEvent.data.object;
      let email = '';
      if (sub.customer) email = await stripeGetCustomerEmail(sub.customer, secrets.stripeSecret);
      if (email) {
        try { await setPremiumPending(email, sub.id); }
        catch(e) { console.error('DB error in subscription webhook:', e); }
      }
    }

    if (stripeEvent.type === 'invoice.payment_succeeded') {
      const invoice = stripeEvent.data.object;
      let email = (invoice.customer_email || '').toLowerCase().trim();
      if (!email && invoice.customer) email = await stripeGetCustomerEmail(invoice.customer, secrets.stripeSecret);
      if (email) {
        try { await setPremiumPending(email, invoice.id); }
        catch(e) { console.error('DB error in invoice webhook:', e); }
      }
    }

    return respond(200, { received: true });
  }

  // ── Community Forum ──────────────────────────────────────────────────────────
  // DynamoDB keys:
  //   forum_posts          → { posts: [PostDoc] }  (global feed, newest first)
  //   forum_comments:{id}  → { comments: [CommentDoc] }
  //   forum_reports        → { reports: [ReportDoc] }

  // GET /api/forum/posts  — public feed (no auth required)
  if (path === '/api/forum/posts' && method === 'GET') {
    try {
      const item = await dbGet('forum_posts');
      const data = dbParse(item);
      let posts = Array.isArray(data?.posts) ? data.posts : [];
      // App scoping: each app sees only its own community feed. Legacy posts with no
      // appId are treated as Autism Pathways ('ap'); no query param defaults to 'ap'.
      const qs = event.queryStringParameters || {};
      const filterApp = qs.appId || 'ap';
      posts = posts.filter(p => (p.appId || 'ap') === filterApp);
      return respond(200, { posts });
    } catch(e) {
      console.error('forum/posts GET error:', e);
      return respond(200, { posts: [] });
    }
  }

  // POST /api/forum/posts  — share a journal entry (auth required)
  // Body: { title, body, anonymous }
  if (path === '/api/forum/posts' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Sign in to share.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { title, body: postBody, anonymous, promptId, appId } = body;
    if (!title || !postBody) return respond(400, { error: 'title and body are required.' });
    if (title.length > 200) return respond(400, { error: 'Title too long (max 200 chars).' });
    if (postBody.length > 5000) return respond(400, { error: 'Post too long (max 5000 chars).' });
    try {
      const item = await dbGet('forum_posts');
      const data = dbParse(item);
      const posts = Array.isArray(data?.posts) ? data.posts : [];
      const newPost = {
        id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: title.trim(),
        body: postBody.trim(),
        // Optional: ties this post to a weekly community prompt so it shows up
        // inside that prompt's collapsible thread. null = a general feed post.
        promptId: promptId ? String(promptId).slice(0, 64) : null,
        authorSub: user.sub,
        authorDisplay: await communityDisplayName(user, anonymous),
        anonymous: !!anonymous,
        appId: (appId || 'ap'), // community scoping: 'ap' | 'dp' | 'adult'
        createdAt: new Date().toISOString(),
        commentCount: 0,
        heartCount: 0
      };
      posts.unshift(newPost); // newest first
      if (posts.length > 500) posts.splice(500); // cap at 500 posts
      await dbPut('forum_posts', { posts });
      return respond(201, { post: newPost });
    } catch(e) {
      console.error('forum/posts POST error:', e);
      return respond(500, { error: 'Could not save post.' });
    }
  }

  // DELETE /api/forum/posts  — delete own post
  // Body: { postId }
  if (path === '/api/forum/posts/delete' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Unauthorized' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Unauthorized' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { postId } = body;
    if (!postId) return respond(400, { error: 'postId required.' });
    try {
      const item = await dbGet('forum_posts');
      const data = dbParse(item);
      const posts = Array.isArray(data?.posts) ? data.posts : [];
      const post = posts.find(p => p.id === postId);
      if (!post) return respond(404, { error: 'Post not found.' });
      if (post.authorSub !== user.sub) return respond(403, { error: 'Not your post.' });
      const updated = posts.filter(p => p.id !== postId);
      await dbPut('forum_posts', { posts: updated });
      await dbDelete(`forum_comments:${postId}`);
      return respond(200, { success: true });
    } catch(e) {
      return respond(500, { error: 'Could not delete post.' });
    }
  }

  // GET /api/forum/comments?postId=xxx  — get comments for a post
  if (path === '/api/forum/comments' && method === 'GET') {
    const postId = event.queryStringParameters?.postId;
    if (!postId) return respond(400, { error: 'postId required.' });
    try {
      const item = await dbGet(`forum_comments:${postId}`);
      const data = dbParse(item);
      return respond(200, { comments: Array.isArray(data?.comments) ? data.comments : [] });
    } catch(e) {
      return respond(200, { comments: [] });
    }
  }

  // POST /api/forum/comments  — add a comment or reply (auth required)
  // Body: { postId, body, parentId?, anonymous }
  if (path === '/api/forum/comments' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Sign in to comment.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { postId, body: commentBody, parentId, anonymous } = body;
    if (!postId || !commentBody) return respond(400, { error: 'postId and body required.' });
    if (commentBody.length > 1000) return respond(400, { error: 'Comment too long (max 1000 chars).' });
    try {
      const item = await dbGet(`forum_comments:${postId}`);
      const data = dbParse(item);
      const comments = Array.isArray(data?.comments) ? data.comments : [];
      const newComment = {
        id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        postId,
        parentId: parentId || null,
        body: commentBody.trim(),
        authorSub: user.sub,
        authorDisplay: await communityDisplayName(user, anonymous),
        anonymous: !!anonymous,
        createdAt: new Date().toISOString(),
        heartCount: 0
      };
      comments.push(newComment);
      await dbPut(`forum_comments:${postId}`, { comments });
      // Update comment count on the post + capture the post for reply notification
      let post = null;
      const postsItem = await dbGet('forum_posts');
      const postsData = dbParse(postsItem);
      if (Array.isArray(postsData?.posts)) {
        const idx = postsData.posts.findIndex(p => p.id === postId);
        if (idx >= 0) {
          post = postsData.posts[idx];
          postsData.posts[idx].commentCount = comments.length;
          await dbPut('forum_posts', { posts: postsData.posts });
        }
      }
      // "Someone replied to you" push — to the parent comment's author when this is
      // a reply, otherwise to the post's author. Never notify yourself.
      try {
        const parentComment = parentId ? comments.find(c => c.id === parentId) : null;
        const recipientSub = parentId ? parentComment?.authorSub : post?.authorSub;
        if (recipientSub && recipientSub !== user.sub) {
          const who = newComment.anonymous ? 'Someone' : newComment.authorDisplay;
          await sendPushToSub(
            recipientSub,
            '💬 New reply in Safe Space',
            `${who} replied to your ${parentId ? 'comment' : 'post'}. Tap to read it.`,
            { route: '/safe-space/community', postId }
          );
        }
      } catch(notifyErr) { console.error('[Push] reply notify failed:', notifyErr?.message); }
      return respond(201, { comment: newComment });
    } catch(e) {
      console.error('forum/comments POST error:', e);
      return respond(500, { error: 'Could not save comment.' });
    }
  }

  // POST /api/forum/heart  — toggle heart on a post or comment (auth required)
  // Body: { type: 'post'|'comment', id, postId? }
  if (path === '/api/forum/heart' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Sign in to heart.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { type, id, postId } = body;
    try {
      if (type === 'post') {
        const item = await dbGet('forum_posts');
        const data = dbParse(item);
        if (!Array.isArray(data?.posts)) return respond(404, { error: 'Not found.' });
        const heartsKey = `forum_hearts:post:${id}`;
        const heartsItem = await dbGet(heartsKey);
        const heartsData = dbParse(heartsItem) || { users: [] };
        const alreadyHearted = heartsData.users.includes(user.sub);
        if (alreadyHearted) {
          heartsData.users = heartsData.users.filter(u => u !== user.sub);
        } else {
          heartsData.users.push(user.sub);
        }
        await dbPut(heartsKey, heartsData);
        const idx = data.posts.findIndex(p => p.id === id);
        if (idx >= 0) {
          data.posts[idx].heartCount = heartsData.users.length;
          await dbPut('forum_posts', { posts: data.posts });
        }
        return respond(200, { hearted: !alreadyHearted, count: heartsData.users.length });
      }
      if (type === 'comment' && postId) {
        const item = await dbGet(`forum_comments:${postId}`);
        const data = dbParse(item);
        if (!Array.isArray(data?.comments)) return respond(404, { error: 'Not found.' });
        const heartsKey = `forum_hearts:comment:${id}`;
        const heartsItem = await dbGet(heartsKey);
        const heartsData = dbParse(heartsItem) || { users: [] };
        const alreadyHearted = heartsData.users.includes(user.sub);
        if (alreadyHearted) {
          heartsData.users = heartsData.users.filter(u => u !== user.sub);
        } else {
          heartsData.users.push(user.sub);
        }
        await dbPut(heartsKey, heartsData);
        const idx = data.comments.findIndex(c => c.id === id);
        if (idx >= 0) {
          data.comments[idx].heartCount = heartsData.users.length;
          await dbPut(`forum_comments:${postId}`, { comments: data.comments });
        }
        return respond(200, { hearted: !alreadyHearted, count: heartsData.users.length });
      }
      return respond(400, { error: 'Invalid type.' });
    } catch(e) {
      return respond(500, { error: 'Could not update heart.' });
    }
  }

  // POST /api/forum/report  — flag a post or comment for review
  // Body: { type: 'post'|'comment', id, reason }
  // Sends email to contact@autismpathways.app via SES
  if (path === '/api/forum/report' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Sign in to report.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { type, id, reason, postId } = body;
    if (!type || !id) return respond(400, { error: 'type and id required.' });
    try {
      // Save report to DynamoDB
      const item = await dbGet('forum_reports');
      const data = dbParse(item) || { reports: [] };
      // Snapshot the reported content so a reviewer sees exactly what was flagged,
      // even if it is edited or removed later.
      let snapshot = null;
      try {
        if (type === 'post') {
          const pd = dbParse(await dbGet('forum_posts'));
          const p = (pd?.posts || []).find(x => x.id === id);
          if (p) snapshot = { postId: p.id, title: p.title || '', body: String(p.body || '').slice(0, 2000), authorDisplay: p.authorDisplay || '', authorSub: p.authorSub || '' };
        } else if (type === 'comment' && postId) {
          const cd = dbParse(await dbGet(`forum_comments:${postId}`));
          const c = (cd?.comments || []).find(x => x.id === id);
          if (c) snapshot = { postId, body: String(c.body || '').slice(0, 2000), authorDisplay: c.authorDisplay || '', authorSub: c.authorSub || '' };
        }
      } catch (_) {}
      data.reports.unshift({
        id: `rpt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type,
        contentId: id,
        postId: snapshot?.postId || postId || (type === 'post' ? id : null),
        snapshot,
        status: 'open',
        reason: reason || 'No reason given',
        reportedBy: user.sub,
        reportedAt: new Date().toISOString()
      });
      if (data.reports.length > 1000) data.reports.splice(1000);
      await dbPut('forum_reports', data);

      // Send email notification via SES
      const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
      const ses = new SESClient({ region: 'us-east-1' });
      try {
        await ses.send(new SendEmailCommand({
          Source: 'contact@autismpathways.app',
          Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
          Message: {
            Subject: { Data: `[AP Forum] Content Reported: ${type} ${id}` },
            Body: {
              Text: {
                Data: `A community forum ${type} has been reported.\n\nContent ID: ${id}\nType: ${type}\nReason: ${reason || 'None given'}\nReported by: ${user.sub}\nTime: ${new Date().toISOString()}\n\nPlease review at your earliest convenience.`
              }
            }
          }
        }));
      } catch(sesErr) {
        // Email failure is non-fatal — report is still saved
        console.error('[SES] send failed:', sesErr?.name, sesErr?.message, JSON.stringify(sesErr));
      }
      // Push notification to admin so reports get reviewed quickly
      await sendAdminPush(
        '🚩 Safe Space report',
        `A ${type === 'comment' ? 'comment' : 'post'} was reported and needs review.`
      );

      return respond(200, { success: true });
    } catch(e) {
      console.error('forum/report error:', e);
      return respond(500, { error: 'Could not submit report.' });
    }
  }

  // ── Phone OTP: Send ─────────────────────────────────────────────────────────
  // POST /api/auth/phone-otp/send
  // Body: { phone: '+15551234567' }
  // Sends a 6-digit OTP via Twilio and stores it in DynamoDB (TTL 10 min)
  if (path === '/api/auth/phone-otp/send' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { phone } = body;
    if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone)) {
      return respond(400, { error: 'A valid E.164 phone number is required (e.g. +15551234567).' });
    }
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
    // Store OTP in DynamoDB
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: {
          pk:        { S: `phone_otp:${phone}` },
          otp:       { S: otp },
          expiresAt: { N: String(expiresAt) },
          attempts:  { N: '0' }
        }
      }));
    } catch(e) {
      console.error('DynamoDB OTP store error:', e);
      return respond(500, { error: 'Could not store OTP.' });
    }
    // ── Deliver the OTP via Twilio (SMS and/or an automated voice call) ────────
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken  = process.env.TWILIO_AUTH_TOKEN;
    const fromPhone  = process.env.TWILIO_PHONE_NUMBER;
    // A2P 10DLC Messaging Service — when set, SMS goes through the approved campaign.
    const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
    // Voice-capable caller ID for phone-call delivery (falls back to fromPhone).
    const voiceFrom = process.env.TWILIO_VOICE_NUMBER || fromPhone;
    // Delivery channel: 'sms' (default), 'voice', or 'both'. Voice needs no 10DLC
    // campaign, so it's the interim channel while the SMS campaign is in review.
    const deliveryMode = (process.env.OTP_DELIVERY || 'sms').toLowerCase();
    if (!accountSid || !authToken) {
      return respond(500, { error: 'SMS service not configured.' });
    }

    // Helper: POST form-encoded data to a Twilio REST resource.
    const twilioPost = (resource, params) => new Promise((resolve, reject) => {
      const postData = new URLSearchParams(params).toString();
      const req = https.request({
        hostname: 'api.twilio.com',
        path: `/2010-04-01/Accounts/${accountSid}/${resource}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(postData),
          'Authorization': 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64')
        }
      }, res => {
        let data = '';
        res.on('data', c => data += c);
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(data); } catch (_) {}
          if (res.statusCode >= 400) reject(new Error(parsed.message || `Twilio error (${res.statusCode})`));
          else resolve(parsed);
        });
      });
      req.on('error', reject);
      req.write(postData);
      req.end();
    });

    const wantSms   = deliveryMode === 'sms'   || deliveryMode === 'both';
    const wantVoice = deliveryMode === 'voice' || deliveryMode === 'both';
    let delivered = false;

    if (wantSms && (messagingServiceSid || fromPhone)) {
      const smsParams = { To: phone, Body: `Your Autism Pathways code is: ${otp}. It expires in 10 minutes.` };
      if (messagingServiceSid) smsParams.MessagingServiceSid = messagingServiceSid;
      else smsParams.From = fromPhone;
      try { await twilioPost('Messages.json', smsParams); delivered = true; }
      catch (e) { console.error('Twilio SMS send error:', e?.message); }
    }

    if (wantVoice && voiceFrom) {
      // Read the code digit-by-digit, twice, with pauses so it's easy to catch.
      const spoken = otp.split('').join(', ');
      const twiml =
        `<Response>` +
        `<Pause length="1"/>` +
        `<Say voice="alice">Hello. This is Autism Pathways with your verification code.</Say>` +
        `<Pause length="1"/>` +
        `<Say voice="alice">Your code is, ${spoken}.</Say>` +
        `<Pause length="1"/>` +
        `<Say voice="alice">Again, your code is, ${spoken}. Goodbye.</Say>` +
        `</Response>`;
      try { await twilioPost('Calls.json', { To: phone, From: voiceFrom, Twiml: twiml }); delivered = true; }
      catch (e) { console.error('Twilio voice send error:', e?.message); }
    }

    if (!delivered) {
      return respond(500, { error: 'Could not send your code. Please try again.' });
    }
    return respond(200, { success: true, message: 'OTP sent.' });
  }

  // ── Phone OTP: Verify ────────────────────────────────────────────────────────
  // POST /api/auth/phone-otp/verify
  // Body: { phone: '+15551234567', otp: '123456', firstName?: string, lastName?: string }
  // Verifies OTP, creates/finds Cognito user, returns tokens
  if (path === '/api/auth/phone-otp/verify' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { phone, otp, firstName, lastName } = body;
    if (!phone || !otp) return respond(400, { error: 'Phone and OTP are required.' });
    // Fetch stored OTP
    let stored;
    try {
      const res = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { pk: { S: `phone_otp:${phone}` } } }));
      stored = res.Item;
    } catch(e) {
      return respond(500, { error: 'Could not verify OTP.' });
    }
    if (!stored) return respond(400, { error: 'No OTP found for this number. Please request a new code.' });
    if (Date.now() > Number(stored.expiresAt.N)) {
      return respond(400, { error: 'OTP has expired. Please request a new code.' });
    }
    const attempts = Number(stored.attempts?.N || '0');
    if (attempts >= 5) return respond(429, { error: 'Too many attempts. Please request a new code.' });
    if (stored.otp.S !== otp) {
      // Increment attempts
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { ...stored, attempts: { N: String(attempts + 1) } }
      }));
      return respond(400, { error: 'Incorrect code. Please try again.' });
    }
    // OTP valid — delete it
    await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { pk: { S: `phone_otp:${phone}` } } }));
    // Find or create Cognito user by phone
    const { AdminCreateUserCommand, AdminSetUserPasswordCommand, AdminInitiateAuthCommand, ListUsersCommand } = require('@aws-sdk/client-cognito-identity-provider');
    const USER_POOL_ID = 'us-east-2_cRdQiPSDK';
    const CLIENT_ID    = '1pude0u2krj3qbt48ij0igooeb';
    // The Cognito pool requires email-format usernames (UsernameAttributes: email),
    // so a raw "phone_..." username fails AdminCreateUser. Use a synthetic email
    // derived from the phone number (never emailed — MessageAction SUPPRESS), and
    // keep the real phone number as an attribute.
    const username = `phone_${phone.replace(/\+/g, '')}@phone.autismpathways.app`;
    let userExists = false;
    try {
      const listRes = await cognito.send(new ListUsersCommand({
        UserPoolId: USER_POOL_ID,
        Filter: `email = "${username}"`
      }));
      userExists = (listRes.Users || []).length > 0;
    } catch(e) { /* user not found */ }
    if (!userExists) {
      // Create new user
      const userAttrs = [
        { Name: 'email', Value: username },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'phone_number', Value: phone },
        { Name: 'phone_number_verified', Value: 'true' }
      ];
      if (firstName) userAttrs.push({ Name: 'given_name', Value: firstName });
      if (lastName)  userAttrs.push({ Name: 'family_name', Value: lastName });
      try {
        await cognito.send(new AdminCreateUserCommand({
          UserPoolId: USER_POOL_ID,
          Username: username,
          UserAttributes: userAttrs,
          MessageAction: 'SUPPRESS' // don't send welcome email
        }));
      } catch(e) {
        console.error('AdminCreateUser error:', e);
        return respond(500, { error: 'Could not create account.' });
      }
    }
    // Set a deterministic password so we can use USER_PASSWORD_AUTH
    const tempPassword = `Ap!${phone.slice(-6)}Otp#${otp}`;
    try {
      await cognito.send(new AdminSetUserPasswordCommand({
        UserPoolId: USER_POOL_ID,
        Username: username,
        Password: tempPassword,
        Permanent: true
      }));
    } catch(e) {
      console.error('AdminSetUserPassword error:', e);
      return respond(500, { error: 'Could not authenticate.' });
    }
    // Sign in and return tokens
    try {
      const authRes = await cognito.send(new AdminInitiateAuthCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: username, PASSWORD: tempPassword }
      }));
      return respond(200, {
        token:        authRes.AuthenticationResult.AccessToken,
        idToken:      authRes.AuthenticationResult.IdToken,
        refreshToken: authRes.AuthenticationResult.RefreshToken,
        isNewUser:    !userExists
      });
    } catch(e) {
      console.error('AdminInitiateAuth error:', e);
      return respond(500, { error: 'Authentication failed.' });
    }
  }

  // ── Auth: Apple Social Exchange ──────────────────────────────────────────────
  // POST /api/auth/apple-exchange
  // Body: { identityToken: string, email?: string, firstName?: string, lastName?: string }
  // Verifies Apple JWT, creates/finds Cognito user, returns Cognito tokens
  if (path === '/api/auth/apple-exchange' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { identityToken, email: appleEmail, firstName, lastName, appId } = body;
    if (!identityToken) return respond(400, { error: 'identityToken is required.' });
    // Decode the Apple JWT payload (we trust Apple's token since it comes from the device)
    // For server-side verification we decode and use the sub as a stable identifier
    let appleSub, resolvedEmail;
    try {
      const parts = identityToken.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT format');
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      appleSub = payload.sub;
      resolvedEmail = appleEmail || payload.email || `apple_${appleSub}@privaterelay.appleid.com`;
      // Basic sanity: must be issued by Apple
      if (payload.iss !== 'https://appleid.apple.com') throw new Error('Not an Apple token');
      // Must not be expired (with 5-min clock skew tolerance)
      if (payload.exp < Math.floor(Date.now() / 1000) - 300) throw new Error('Token expired');
    } catch(e) {
      return respond(401, { error: 'Invalid Apple identity token: ' + e.message });
    }
    const { AdminCreateUserCommand, AdminSetUserPasswordCommand, AdminInitiateAuthCommand, ListUsersCommand } = require('@aws-sdk/client-cognito-identity-provider');
    // Native Apple sign-in lands the user in that app's OWN pool (DP/Adult/AP).
    const _app = POOL_BY_APP[appId] || POOL_BY_APP.ap;
    const USER_POOL_ID = _app.poolId;
    const CLIENT_ID    = _app.clientId;
    // Cognito pool requires email as username — use resolvedEmail as the username.
    // Store the Apple sub as a custom attribute so we can still look users up by sub.
    const username = resolvedEmail;
    let userExists = false;
    try {
      const listRes = await cognito.send(new ListUsersCommand({
        UserPoolId: USER_POOL_ID,
        Filter: `email = "${resolvedEmail}"`
      }));
      userExists = (listRes.Users || []).length > 0;
    } catch(e) { /* user not found */ }
    if (!userExists) {
      const userAttrs = [
        { Name: 'email', Value: resolvedEmail },
        { Name: 'email_verified', Value: 'true' }
      ];
      if (firstName) userAttrs.push({ Name: 'given_name', Value: firstName });
      if (lastName)  userAttrs.push({ Name: 'family_name', Value: lastName });
      try {
        await cognito.send(new AdminCreateUserCommand({
          UserPoolId: USER_POOL_ID,
          Username: username,
          UserAttributes: userAttrs,
          MessageAction: 'SUPPRESS'
        }));
        console.log('[apple-exchange] Created new Cognito user:', username);
      } catch(e) {
        console.error('Apple AdminCreateUser error:', e);
        return respond(500, { error: 'Could not create account: ' + e.message });
      }
    } else {
      console.log('[apple-exchange] Existing Cognito user found:', username);
    }
    // Deterministic password tied to the stable Apple sub
    const tempPassword = `Ap!Apple${appleSub.slice(-8)}#Jwt`;
    try {
      await cognito.send(new AdminSetUserPasswordCommand({
        UserPoolId: USER_POOL_ID,
        Username: username,
        Password: tempPassword,
        Permanent: true
      }));
    } catch(e) {
      console.error('Apple AdminSetUserPassword error:', e);
      return respond(500, { error: 'Could not authenticate: ' + e.message });
    }
    try {
      const authRes = await cognito.send(new AdminInitiateAuthCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: username, PASSWORD: tempPassword }
      }));
      console.log('[apple-exchange] Auth success for:', username);
      return respond(200, {
        token:        authRes.AuthenticationResult.AccessToken,
        idToken:      authRes.AuthenticationResult.IdToken,
        refreshToken: authRes.AuthenticationResult.RefreshToken,
        isNewUser:    !userExists
      });
    } catch(e) {
      console.error('Apple AdminInitiateAuth error:', e);
      return respond(500, { error: 'Authentication failed: ' + e.message });
    }
  }

  // ── Auth: Google Social Exchange ──────────────────────────────────────────────
  // POST /api/auth/google-exchange
  // Body: { idToken: string, email?: string, firstName?: string, lastName?: string }
  // Verifies Google JWT payload, creates/finds Cognito user, returns Cognito tokens
  if (path === '/api/auth/google-exchange' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { idToken: googleIdToken, email: googleEmail, firstName, lastName } = body;
    if (!googleIdToken) return respond(400, { error: 'idToken is required.' });
    let googleSub, resolvedEmail;
    try {
      const parts = googleIdToken.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT format');
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      googleSub = payload.sub;
      resolvedEmail = googleEmail || payload.email || `google_${googleSub}@gmail.com`;
      if (!payload.iss || (!payload.iss.includes('accounts.google.com') && !payload.iss.includes('cognito'))) {
        // Allow Cognito-issued tokens through (Google via Cognito Hosted UI)
        // If it's already a Cognito token, just use it directly
        if (payload.iss && payload.iss.includes('cognito')) {
          // Already a Cognito token — return it as-is
          return respond(200, { idToken: googleIdToken, token: googleIdToken, isNewUser: false });
        }
      }
      if (payload.exp < Math.floor(Date.now() / 1000) - 300) throw new Error('Token expired');
    } catch(e) {
      return respond(401, { error: 'Invalid Google identity token: ' + e.message });
    }
    const { AdminCreateUserCommand, AdminSetUserPasswordCommand, AdminInitiateAuthCommand, ListUsersCommand } = require('@aws-sdk/client-cognito-identity-provider');
    const USER_POOL_ID = 'us-east-2_cRdQiPSDK';
    const CLIENT_ID    = '1pude0u2krj3qbt48ij0igooeb';
    const username = `google_${googleSub}`;
    let userExists = false;
    try {
      const listRes = await cognito.send(new ListUsersCommand({
        UserPoolId: USER_POOL_ID,
        Filter: `username = "${username}"`
      }));
      userExists = (listRes.Users || []).length > 0;
    } catch(e) { /* user not found */ }
    if (!userExists) {
      const userAttrs = [
        { Name: 'email', Value: resolvedEmail },
        { Name: 'email_verified', Value: 'true' }
      ];
      if (firstName) userAttrs.push({ Name: 'given_name', Value: firstName });
      if (lastName)  userAttrs.push({ Name: 'family_name', Value: lastName });
      try {
        await cognito.send(new AdminCreateUserCommand({
          UserPoolId: USER_POOL_ID,
          Username: username,
          UserAttributes: userAttrs,
          MessageAction: 'SUPPRESS'
        }));
      } catch(e) {
        console.error('Google AdminCreateUser error:', e);
        return respond(500, { error: 'Could not create account.' });
      }
    }
    const tempPassword = `Ap!Google${googleSub.slice(-8)}#Jwt`;
    try {
      await cognito.send(new AdminSetUserPasswordCommand({
        UserPoolId: USER_POOL_ID,
        Username: username,
        Password: tempPassword,
        Permanent: true
      }));
    } catch(e) {
      console.error('Google AdminSetUserPassword error:', e);
      return respond(500, { error: 'Could not authenticate.' });
    }
    try {
      const authRes = await cognito.send(new AdminInitiateAuthCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: username, PASSWORD: tempPassword }
      }));
      return respond(200, {
        token:        authRes.AuthenticationResult.AccessToken,
        idToken:      authRes.AuthenticationResult.IdToken,
        refreshToken: authRes.AuthenticationResult.RefreshToken,
        isNewUser:    !userExists
      });
    } catch(e) {
      console.error('Google AdminInitiateAuth error:', e);
      return respond(500, { error: 'Authentication failed.' });
    }
  }

  // ── Auth: Refresh Token ────────────────────────────────────────────────────
  // POST /api/auth/refresh
  // Body: { refreshToken }
  if (path === '/api/auth/refresh' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { refreshToken } = body;
    if (!refreshToken) return respond(400, { error: 'refreshToken required.' });
    try {
      const result = await cognito.send(new InitiateAuthCommand({
        ClientId: '1pude0u2krj3qbt48ij0igooeb',
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        AuthParameters: { REFRESH_TOKEN: refreshToken }
      }));
      const auth = result.AuthenticationResult;
      if (!auth || !auth.AccessToken) return respond(401, { error: 'Token refresh failed.' });
      return respond(200, { token: auth.AccessToken, idToken: auth.IdToken || null });
    } catch(e) {
      console.error('Token refresh error:', e);
      const msg = (e.name === 'NotAuthorizedException') ? 'Invalid Refresh Token' : 'Token refresh failed.';
      return respond(401, { error: msg });
    }
  }

  // ── Admin helpers ────────────────────────────────────────────────────────────
  // Admin = token belongs to jessienrabe@gmail.com OR sub is registered in admin_config
  async function verifyAdmin(ev) {
    const tok = extractBearer(ev);
    if (!tok) return null;
    try {
      const u = await cognitoGetUser(tok);
      // Check email match (works for email/Google login)
      if (u.email && u.email.toLowerCase() === 'jessienrabe@gmail.com') return u;
      // Check against stored admin subs (works for Apple/phone login)
      const cfg = await dbGet('admin_config').catch(() => null);
      const adminData = cfg ? dbParse(cfg) : null;
      if (adminData && Array.isArray(adminData.adminSubs) && adminData.adminSubs.includes(u.sub)) return u;
      return null;
    } catch(e) { return null; }
  }

  // POST /api/admin/setup — call once while logged in to register your Cognito sub as admin
  if (path === '/api/admin/setup' && method === 'POST') {
    const tok = extractBearer(event);
    if (!tok) return respond(401, { error: 'No token.' });
    try {
      console.log('[admin/setup] token_prefix=' + (tok || '').slice(0,20));
      const u = await cognitoGetUser(tok);
      console.log('[admin/setup] user=' + JSON.stringify(u));
      const cfg = await dbGet('admin_config').catch(() => null);
      const adminData = cfg ? dbParse(cfg) : null;
      console.log('[admin/setup] adminData=' + JSON.stringify(adminData));
      const isEmailAdmin = u.email && u.email.toLowerCase() === 'jessienrabe@gmail.com';
      const isFirstSetup = !adminData || !adminData.adminSubs || adminData.adminSubs.length === 0;
      console.log('[admin/setup] isEmailAdmin=' + isEmailAdmin + ' isFirstSetup=' + isFirstSetup);
      if (!isEmailAdmin && !isFirstSetup) return respond(403, { error: 'Not authorized.' });
      const subs = adminData?.adminSubs || [];
      if (!subs.includes(u.sub)) subs.push(u.sub);
      await dbPut('admin_config', { adminSubs: subs, email: u.email, updatedAt: new Date().toISOString() });
      return respond(200, { success: true, sub: u.sub, email: u.email });
    } catch(e) { return respond(500, { error: 'Setup failed: ' + e.message }); }
  }

  // ── Admin: Provider Submissions ──────────────────────────────────────────────
  // GET /api/admin/submissions
  if (path === '/api/admin/submissions' && method === 'GET') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try {
      const item = await dbGet('admin_provider_submissions');
      const data = dbParse(item) || { submissions: [] };
      return respond(200, { submissions: data.submissions || [] });
    } catch(e) { return respond(500, { error: 'Failed to fetch submissions.' }); }
  }

  // POST /api/admin/submissions  (public — called by caregivers on submit)
  if (path === '/api/admin/submissions' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    if (!body.providerName || !body.providerType || !body.specialty) {
      return respond(400, { error: 'providerName, providerType, and specialty are required.' });
    }
    try {
      const item = await dbGet('admin_provider_submissions');
      const data = dbParse(item) || { submissions: [] };
      const newSub = { ...body, id: `sub_${Date.now()}_${Math.random().toString(36).slice(2,8)}`, status: 'pending_review', submittedAt: new Date().toISOString() };
      data.submissions.unshift(newSub);
      if (data.submissions.length > 2000) data.submissions.splice(2000);
      await dbPut('admin_provider_submissions', data);
      // Notify owner via SES
      try {
        const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
        const ses = new SESClient({ region: 'us-east-1' });
        await ses.send(new SendEmailCommand({
          Source: 'contact@autismpathways.app',
          Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
          Message: {
            Subject: { Data: '🏥 New Provider Submission — Review Required' },
            Body: { Text: { Data: [
              'A new provider has been submitted for review.',
              '',
              `Provider: ${newSub.providerName}`,
              `Type: ${newSub.providerType}`,
              `Specialty: ${newSub.specialty}`,
              `State: ${newSub.state || 'Not provided'}`,
              `Submitted by: ${newSub.submittedBy || 'Anonymous'}`,
              `Time: ${newSub.submittedAt}`,
              '',
              'Open Admin Dashboard in the app to approve or decline.',
            ].join('\n') } }
          }
        }));
      } catch(sesErr) { console.error('[SES] submission notify failed:', sesErr?.name, sesErr?.message, JSON.stringify(sesErr)); }
      // Push notification to admin
      await sendAdminPush(
        '📥 New Provider Submission',
        `${newSub.providerName} (${newSub.specialty}) was submitted for review.`
      );
      return respond(201, { submission: newSub });
    } catch(e) { return respond(500, { error: 'Failed to save submission.' }); }
  }

  // PUT /api/admin/submissions/:id  (admin only)
  if (path.startsWith('/api/admin/submissions/') && method === 'PUT') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const subId = path.replace('/api/admin/submissions/', '');
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { status, adminNote } = body;
    if (!status || !['approved','declined'].includes(status)) return respond(400, { error: "status must be 'approved' or 'declined'" });
    try {
      const item = await dbGet('admin_provider_submissions');
      const data = dbParse(item) || { submissions: [] };
      const idx = data.submissions.findIndex(s => s.id === subId);
      if (idx === -1) return respond(404, { error: 'Submission not found.' });
      const updatedSub = { ...data.submissions[idx], status, adminNote: adminNote || null, reviewedAt: new Date().toISOString() };
      data.submissions[idx] = updatedSub;
      await dbPut('admin_provider_submissions', data);

      // If approved, add to the public provider directory
      if (status === 'approved') {
        try {
          const provItem = await dbGet('admin_registered_providers');
          const provData = dbParse(provItem) || { providers: [] };
          // Remove any existing entry for this submission to avoid duplicates
          provData.providers = provData.providers.filter(p => p.submissionId !== subId);
          provData.providers.unshift({
            id: `prov_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,
            submissionId: subId,
            providerName: updatedSub.providerName,
            providerType: updatedSub.providerType || 'Provider',
            specialty: updatedSub.specialty,
            state: updatedSub.state || '',
            phone: updatedSub.phone || '',
            website: updatedSub.website || '',
            description: updatedSub.description || '',
            medicaidAccepted: updatedSub.medicaidAccepted || false,
            acceptingNew: updatedSub.acceptingPatients !== false,
            openToConnect: false, // provider must opt in via their own account
            tags: updatedSub.tags || [],
            approvedAt: new Date().toISOString(),
          });
          await dbPut('admin_registered_providers', provData);
          console.log('[admin/submissions] Approved and added to directory:', updatedSub.providerName);
        } catch(provErr) {
          console.error('[admin/submissions] Failed to add to directory:', provErr?.message);
          // Don't fail the whole request — submission status is already updated
        }
      }

      // If declined, remove from directory if it was previously approved
      if (status === 'declined') {
        try {
          const provItem = await dbGet('admin_registered_providers');
          const provData = dbParse(provItem) || { providers: [] };
          const before = provData.providers.length;
          provData.providers = provData.providers.filter(p => p.submissionId !== subId);
          if (provData.providers.length !== before) {
            await dbPut('admin_registered_providers', provData);
            console.log('[admin/submissions] Removed declined provider from directory:', subId);
          }
        } catch(provErr) {
          console.error('[admin/submissions] Failed to remove from directory:', provErr?.message);
        }
      }

      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Failed to update submission.' }); }
  }

  // ── Admin: Hardship Applications ─────────────────────────────────────────────
  // GET /api/admin/hardship
  if (path === '/api/admin/hardship' && method === 'GET') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try {
      const item = await dbGet('admin_hardship_applications');
      const data = dbParse(item) || { applications: [] };
      return respond(200, { applications: data.applications || [] });
    } catch(e) { return respond(500, { error: 'Failed to fetch applications.' }); }
  }

  // POST /api/admin/hardship  (public — called by applicants on submit)
  if (path === '/api/admin/hardship' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    if (!body.email) return respond(400, { error: 'email is required.' });
    try {
      const item = await dbGet('admin_hardship_applications');
      const data = dbParse(item) || { applications: [] };
      const newApp = { ...body, id: `hrd_${Date.now()}_${Math.random().toString(36).slice(2,8)}`, status: 'pending', submittedAt: new Date().toISOString() };
      data.applications.unshift(newApp);
      if (data.applications.length > 1000) data.applications.splice(1000);
      await dbPut('admin_hardship_applications', data);
      // Notify owner via SES
      try {
        const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
        const ses = new SESClient({ region: 'us-east-1' });
        await ses.send(new SendEmailCommand({
          Source: 'contact@autismpathways.app',
          Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
          Message: {
            Subject: { Data: '💜 New Hardship Application — Review Required' },
            Body: { Text: { Data: [
              'A new hardship application has been submitted.',
              '',
              `Email: ${newApp.email}`,
              `Income: ${newApp.incomeLabel || newApp.income || 'Not provided'}`,
              `State: ${newApp.state || 'Not provided'}`,
              `Waiver Status: ${newApp.waiverStatus || 'Not provided'}`,
              `Time: ${newApp.submittedAt}`,
              '',
              'Open Admin Dashboard in the app to approve or decline.',
            ].join('\n') } }
          }
        }));
      } catch(sesErr) { console.error('[SES] hardship notify failed:', sesErr?.name, sesErr?.message, JSON.stringify(sesErr)); }
      return respond(201, { application: newApp });
    } catch(e) { return respond(500, { error: 'Failed to save application.' }); }
  }

  // PUT /api/admin/hardship/:id  (admin only)
  if (path.startsWith('/api/admin/hardship/') && method === 'PUT') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const appId = path.replace('/api/admin/hardship/', '');
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { status, promoCode } = body;
    if (!status || !['approved','declined','pending'].includes(status)) return respond(400, { error: "status must be 'approved', 'declined', or 'pending'" });
    try {
      const item = await dbGet('admin_hardship_applications');
      const data = dbParse(item) || { applications: [] };
      const idx = data.applications.findIndex(a => a.id === appId);
      if (idx === -1) return respond(404, { error: 'Application not found.' });
      data.applications[idx] = { ...data.applications[idx], status, promoCode: promoCode || null, reviewedAt: new Date().toISOString() };
      await dbPut('admin_hardship_applications', data);
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Failed to update application.' }); }
  }

  // ── Admin: Forum Reports ─────────────────────────────────────────────────────
  // GET /api/admin/forum-reports
  if (path === '/api/admin/forum-reports' && method === 'GET') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try {
      const item = await dbGet('forum_reports');
      const data = dbParse(item) || { reports: [] };
      return respond(200, { reports: data.reports || [] });
    } catch(e) { return respond(500, { error: 'Failed to fetch reports.' }); }
  }

  // PUT /api/admin/forum-reports/:id  — mark a report resolved or dismissed
  if (path.startsWith('/api/admin/forum-reports/') && method === 'PUT') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const reportId = path.replace('/api/admin/forum-reports/', '');
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { status } = body;
    if (!['open', 'resolved', 'dismissed'].includes(status)) return respond(400, { error: "status must be 'open', 'resolved' or 'dismissed'" });
    try {
      const item = await dbGet('forum_reports');
      const data = dbParse(item) || { reports: [] };
      const idx = data.reports.findIndex(r => r.id === reportId);
      if (idx === -1) return respond(404, { error: 'Report not found.' });
      data.reports[idx] = { ...data.reports[idx], status, reviewedAt: new Date().toISOString() };
      await dbPut('forum_reports', data);
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Failed to update report.' }); }
  }

  // DELETE /api/admin/forum-comments/:postId/:commentId  — remove one comment (and its replies)
  if (path.startsWith('/api/admin/forum-comments/') && method === 'DELETE') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const [postId, commentId] = path.replace('/api/admin/forum-comments/', '').split('/');
    if (!postId || !commentId) return respond(400, { error: 'postId and commentId required.' });
    try {
      const data = dbParse(await dbGet(`forum_comments:${postId}`));
      const comments = Array.isArray(data?.comments) ? data.comments : [];
      const kept = comments.filter(c => c.id !== commentId && c.parentId !== commentId);
      await dbPut(`forum_comments:${postId}`, { comments: kept });
      const postsData = dbParse(await dbGet('forum_posts'));
      if (Array.isArray(postsData?.posts)) {
        const idx = postsData.posts.findIndex(p => p.id === postId);
        if (idx >= 0) { postsData.posts[idx].commentCount = kept.length; await dbPut('forum_posts', { posts: postsData.posts }); }
      }
      return respond(200, { success: true, deleted: comments.length - kept.length });
    } catch(e) { return respond(500, { error: 'Failed to delete comment.' }); }
  }

  // ── Admin: Forum Posts (all + admin delete) ──────────────────────────────────
  // GET /api/admin/forum-posts
  if (path === '/api/admin/forum-posts' && method === 'GET') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try {
      const item = await dbGet('forum_posts');
      const data = dbParse(item);
      return respond(200, { posts: Array.isArray(data?.posts) ? data.posts : [] });
    } catch(e) { return respond(500, { error: 'Failed to fetch posts.' }); }
  }

  // DELETE /api/admin/forum-posts/:postId
  if (path.startsWith('/api/admin/forum-posts/') && method === 'DELETE') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const postId = path.replace('/api/admin/forum-posts/', '');
    try {
      const item = await dbGet('forum_posts');
      const data = dbParse(item);
      const posts = Array.isArray(data?.posts) ? data.posts : [];
      const updated = posts.filter(p => p.id !== postId);
      await dbPut('forum_posts', { posts: updated });
      try { await dbDelete(`forum_comments:${postId}`); } catch(_) {}
      return respond(200, { success: true, deleted: posts.length - updated.length });
    } catch(e) { return respond(500, { error: 'Failed to delete post.' }); }
  }

    // ── Admin: Self-registered Providers ────────────────────────────────────────
  // GET /api/admin/providers
  if (path === '/api/admin/providers' && method === 'GET') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try {
      const item = await dbGet('admin_registered_providers');
      const data = dbParse(item) || { providers: [] };
      return respond(200, { providers: data.providers || [] });
    } catch(e) { return respond(500, { error: 'Failed to fetch providers.' }); }
  }

  // ── Cloud Sync (backup / restore) ─────────────────────────────────────────────
  // POST /api/sync/backup  — upserts a full AsyncStorage snapshot keyed by cognitoUserId
  if (path === '/api/sync/backup' && method === 'POST') {
    // PAUSED: no new data is collected until the app asks for consent. See
    // SYNC_WRITES_ENABLED at the top of this file. Restore/delete remain live.
    if (!SYNC_WRITES_ENABLED) {
      return respond(503, {
        error: 'Cloud backup is paused while we add a proper opt-in. Your data on this device is unaffected.',
        paused: true,
      });
    }
    // AUTH: a caller may only write their OWN backup. The identity in the body is
    // never trusted on its own — it must be provably owned by the bearer token.
    const authed = await authorizeSyncOwner(event, (() => {
      try { return JSON.parse(event.body || '{}').cognitoUserId; } catch(e) { return null; }
    })());
    if (authed.error) return respond(authed.status, { error: authed.error });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { cognitoUserId, data } = body;
    if (!cognitoUserId || typeof data !== 'object' || data === null) {
      return respond(400, { error: 'cognitoUserId and data object are required.' });
    }
    const dataJson = JSON.stringify(data);
    if (Buffer.byteLength(dataJson, 'utf8') > 350000) {
      return respond(413, { error: 'Backup too large (max 350 KB for DynamoDB).' });
    }
    try {
      await dbPut(`sync:${cognitoUserId}`, { data, backedUpAt: new Date().toISOString() });
      return respond(200, { success: true, sizeBytes: Buffer.byteLength(dataJson, 'utf8') });
    } catch(e) { return respond(500, { error: 'Backup failed.' }); }
  }

  // GET /api/sync/restore?cognitoUserId=xxx
  if (path === '/api/sync/restore' && method === 'GET') {
    const qs = event.queryStringParameters || {};
    const cognitoUserId = qs.cognitoUserId;
    if (!cognitoUserId) return respond(400, { error: 'cognitoUserId is required.' });
    // AUTH: a caller may only read their OWN backup.
    const authed = await authorizeSyncOwner(event, cognitoUserId);
    if (authed.error) return respond(authed.status, { error: authed.error });
    try {
      const item = await dbGet(`sync:${cognitoUserId}`);
      const stored = dbParse(item);
      if (!stored || !stored.data) return respond(200, { data: null });
      return respond(200, { data: stored.data, backedUpAt: stored.backedUpAt || null });
    } catch(e) { return respond(500, { error: 'Restore failed.' }); }
  }

  // DELETE /api/sync/backup?cognitoUserId=xxx — erase this user's cloud backup.
  // Exists so "Delete All My Data" and account deletion can actually delete it.
  if (path === '/api/sync/backup' && method === 'DELETE') {
    const qs = event.queryStringParameters || {};
    const cognitoUserId = qs.cognitoUserId;
    if (!cognitoUserId) return respond(400, { error: 'cognitoUserId is required.' });
    const authed = await authorizeSyncOwner(event, cognitoUserId);
    if (authed.error) return respond(authed.status, { error: authed.error });
    try {
      await dbDelete(`sync:${cognitoUserId}`);
      return respond(200, { success: true, deleted: true });
    } catch(e) {
      console.error('sync delete error:', e?.message);
      return respond(500, { error: 'Delete failed.' });
    }
  }

  // ── Google Places Proxy ──────────────────────────────────────────────────
  const GMAPS_KEY = process.env.GOOGLE_MAPS_API_KEY || '';

  // GET /api/places/autocomplete?input=...
  // Uses Places API (New) v1 — returns predictions in legacy-compatible format
  if (path === '/api/places/autocomplete' && method === 'GET') {
    const qs = event.queryStringParameters || {};
    const input = (qs.input || '').trim();
    if (!input || input.length < 2) return respond(200, { predictions: [] });
    if (!GMAPS_KEY) return respond(500, { error: 'Maps not configured.' });
    try {
      const reqBody = JSON.stringify({ input, includedRegionCodes: ['us'] });
      const data = await new Promise((resolve, reject) => {
        const req = https.request({
          hostname: 'places.googleapis.com',
          path: '/v1/places:autocomplete',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': GMAPS_KEY,
            'Content-Length': Buffer.byteLength(reqBody),
          },
        }, res => {
          let raw = '';
          res.on('data', c => raw += c);
          res.on('end', () => { try { resolve(JSON.parse(raw)); } catch(e) { reject(e); } });
        });
        req.on('error', reject);
        req.write(reqBody);
        req.end();
      });
      // Normalize to legacy predictions format for the app
      const predictions = (data.suggestions || []).map(s => {
        const p = s.placePrediction || {};
        return {
          place_id: p.placeId || '',
          description: p.text?.text || '',
          structured_formatting: {
            main_text: p.structuredFormat?.mainText?.text || '',
            secondary_text: p.structuredFormat?.secondaryText?.text || '',
          },
        };
      });
      return respond(200, { predictions, status: data.error ? 'ERROR' : 'OK' });
    } catch(e) { return respond(500, { error: 'Places autocomplete failed.' }); }
  }

  // GET /api/places/details?place_id=...
  // Uses Places API (New) v1 — returns result in legacy-compatible format
  if (path === '/api/places/details' && method === 'GET') {
    const qs = event.queryStringParameters || {};
    const placeId = qs.place_id || '';
    if (!placeId) return respond(400, { error: 'place_id required.' });
    if (!GMAPS_KEY) return respond(500, { error: 'Maps not configured.' });
    try {
      const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?fields=addressComponents,formattedAddress,location`;
      const data = await new Promise((resolve, reject) => {
        https.get(url, { headers: { 'X-Goog-Api-Key': GMAPS_KEY } }, res => {
          let raw = '';
          res.on('data', c => raw += c);
          res.on('end', () => { try { resolve(JSON.parse(raw)); } catch(e) { reject(e); } });
        }).on('error', reject);
      });
      // Normalize to legacy address_components format
      const address_components = (data.addressComponents || []).map(c => ({
        long_name: c.longText || '',
        short_name: c.shortText || '',
        types: c.types || [],
      }));
      return respond(200, {
        result: {
          address_components,
          formatted_address: data.formattedAddress || '',
          geometry: data.location ? { location: { lat: data.location.latitude, lng: data.location.longitude } } : null,
        },
        status: data.error ? 'ERROR' : 'OK',
      });
    } catch(e) { return respond(500, { error: 'Places details failed.' }); }
  }

  // ── Provider Self-Registration ───────────────────────────────────────────────
  // POST /api/providers/register  (auth required)
  if (path === '/api/providers/register' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Sign in to register as a provider.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { deviceId, providerName, practiceName, specialty, state, city, county, bio, medicaidAccepted, telehealth, acceptingNew, openToConnect, tags, phone, website, npiNumber, einNumber, credentialPhotoUrl, verificationStatus, logoUrl, bannerUrl, hoursText, agesServed, languages, insurances, audiences } = body;
    if (!providerName || !specialty) return respond(400, { error: 'providerName and specialty are required.' });
    try {
      const item = await dbGet('admin_registered_providers');
      const data = dbParse(item) || { providers: [] };
      const providers = Array.isArray(data.providers) ? data.providers : [];
      // Upsert by deviceId or userSub
      const idx = providers.findIndex(p => p.deviceId === deviceId || p.userSub === user.sub);
      // Preserve existing practiceName and verification fields if not provided in this call
      const existing = idx >= 0 ? providers[idx] : {};
      // Determine verification status: if submitting new credentials, set to pending_review
      const hasNewCredentials = npiNumber || einNumber || credentialPhotoUrl;
      const newVerificationStatus = hasNewCredentials ? 'pending_review'
        : (existing.verificationStatus || 'unverified');
      // Track all historical deviceIds so we can always find old connection requests
      const prevIds = existing.previousDeviceIds || [];
      if (existing.deviceId && deviceId && existing.deviceId !== deviceId && !prevIds.includes(existing.deviceId)) {
        prevIds.push(existing.deviceId);
      }
      const providerDoc = {
        id: existing.id || `prov_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
        deviceId: deviceId || null,
        previousDeviceIds: prevIds,
        userSub: user.sub,
        userEmail: user.email,
        providerName: providerName.trim(),
        practiceName: practiceName || existing.practiceName || null,
        specialty,
        state: state || existing.state || null,
        city: city || existing.city || null,
        county: county || existing.county || null,
        phone: phone || existing.phone || null,
        website: website || existing.website || null,
        // An empty string means the provider removed it; undefined means "leave as is".
        logoUrl: logoUrl === '' ? null : (logoUrl || existing.logoUrl || null),
        // Banner photos must be ones uploaded through our own upload link.
        bannerUrl: (typeof bannerUrl === 'string' && bannerUrl.startsWith('https://ap-public-assets-988261628792-us-east-2.s3.us-east-2.amazonaws.com/banners/'))
          ? bannerUrl : (bannerUrl === '' ? null : (existing.bannerUrl || null)),
        hoursText: hoursText || existing.hoursText || null,
        agesServed: agesServed || existing.agesServed || null,
        languages: Array.isArray(languages) ? languages : (existing.languages || []),
        insurances: Array.isArray(insurances) ? insurances : (existing.insurances || []),
        bio: bio || existing.bio || null,
        medicaidAccepted: !!medicaidAccepted,
        telehealth: !!telehealth,
        acceptingNew: acceptingNew !== false,
        openToConnect: !!openToConnect,
        tags: Array.isArray(tags) ? tags : (existing.tags || []),
        // Which app audiences this provider serves (autism / disability / adult).
        // Defaults to ['autism'] for legacy signups that predate the tag.
        audiences: (Array.isArray(audiences) && audiences.length) ? audiences : (existing.audiences || ['autism']),
        npiNumber: npiNumber || existing.npiNumber || null,
        einNumber: einNumber || existing.einNumber || null,
        credentialPhotoUrl: credentialPhotoUrl || existing.credentialPhotoUrl || null,
        verificationStatus: newVerificationStatus,
        lastSeenAt: new Date().toISOString(),
        registeredAt: existing.registeredAt || new Date().toISOString(),
      };
      if (idx >= 0) providers[idx] = providerDoc;
      else providers.unshift(providerDoc);
      if (providers.length > 2000) providers.splice(2000);
      await dbPut('admin_registered_providers', { providers });
      // Migrate connection requests from old deviceId to new deviceId
      // (handles sign-out/reinstall where ap_device_id is regenerated)
      if (deviceId && existing.deviceId && existing.deviceId !== deviceId) {
        try {
          const oldKey = `connection_requests:provider:${existing.deviceId}`;
          const newKey = `connection_requests:provider:${deviceId}`;
          const oldItem = await dbGet(oldKey);
          const oldData = dbParse(oldItem) || { requests: [] };
          if (oldData.requests && oldData.requests.length > 0) {
            const newItem = await dbGet(newKey);
            const newData = dbParse(newItem) || { requests: [] };
            // Merge old requests into new key, deduplicating by id
            const existingIds = new Set((newData.requests || []).map(r => r.id));
            for (const r of oldData.requests) {
              if (!existingIds.has(r.id)) newData.requests.push(r);
            }
            await dbPut(newKey, newData);
            // Clear the old key to avoid stale data
            await dbPut(oldKey, { requests: [] });
            console.log(`[providers/register] Migrated ${oldData.requests.length} connection requests from ${existing.deviceId} to ${deviceId}`);
          }
        } catch(migErr) { console.error('[providers/register] connection migration error:', migErr?.message); }
      }
      // Notify owner via SES if openToConnect is true
      if (openToConnect) {
        try {
          const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
          const ses = new SESClient({ region: 'us-east-1' });
          await ses.send(new SendEmailCommand({
            Source: 'contact@autismpathways.app',
            Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
            Message: {
              Subject: { Data: '🏥 New Provider Ready to Connect — Action Required' },
              Body: { Text: { Data: [
                'A provider has registered and is ready to connect with families.',
                '',
                `Name: ${providerName}`,
                `Specialty: ${specialty}`,
                `State: ${state || 'Not set'}`,
                `Email: ${user.email}`,
                `Medicaid: ${medicaidAccepted ? 'Yes' : 'No'}`,
                `Telehealth: ${telehealth ? 'Yes' : 'No'}`,
                `Accepting New: ${acceptingNew !== false ? 'Yes' : 'No'}`,
                '',
                'Review in Admin Dashboard → Settings → Admin → Admin Dashboard',
              ].join('\n') } }
            }
          }));
        } catch(sesErr) { console.error('[SES] send failed:', sesErr?.name, sesErr?.message, JSON.stringify(sesErr)); }
        // Push notification to admin
        await sendAdminPush(
          '🏥 New Provider Registered',
          `${practiceName || providerName} (${specialty}) just registered and is open to connect.`
        );
      } else if (idx < 0) {
        // New provider registered but not open to connect yet
        try {
          const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
          const ses = new SESClient({ region: 'us-east-1' });
          await ses.send(new SendEmailCommand({
            Source: 'contact@autismpathways.app',
            Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
            Message: {
              Subject: { Data: '📝 New Provider Signed Up' },
              Body: { Text: { Data: [
                'A provider created a profile (not yet open to connect).',
                '',
                `Name: ${providerName}`,
                `Specialty: ${specialty}`,
                `State: ${state || 'Not set'}`,
                `Email: ${user.email}`,
              ].join('\n') } }
            }
          }));
        } catch(sesErr) { console.error('[SES] new provider notify failed:', sesErr?.name, sesErr?.message); }
        await sendAdminPush(
          '📝 New Provider Signed Up',
          `${practiceName || providerName} created a provider profile. Review in Admin Dashboard.`
        );
      }
      return respond(200, { success: true, provider: providerDoc });
    } catch(e) { return respond(500, { error: 'Could not save provider profile.' }); }
  }

  // PUT /api/providers/availability  (auth required)
  // GET /api/providers/me — the signed-in provider's own listing (for the web portal)
  if (path === '/api/providers/me' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch (e) { return respond(401, { error: 'Invalid token.' }); }
    try {
      const data = dbParse(await dbGet('admin_registered_providers')) || { providers: [] };
      const provider = (data.providers || []).find(p => p.userSub === user.sub) || null;
      return respond(200, { provider });
    } catch (e) { return respond(500, { error: 'Could not load your listing.' }); }
  }

  if (path === '/api/providers/availability' && method === 'PUT') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { deviceId, openToConnect } = body;
    try {
      const item = await dbGet('admin_registered_providers');
      const data = dbParse(item) || { providers: [] };
      const providers = Array.isArray(data.providers) ? data.providers : [];
      const idx = providers.findIndex(p => p.deviceId === deviceId || p.userSub === user.sub);
      if (idx < 0) return respond(404, { error: 'Provider not found.' });
      const wasOpen = providers[idx].openToConnect;
      providers[idx].openToConnect = !!openToConnect;
      providers[idx].lastSeenAt = new Date().toISOString();
      await dbPut('admin_registered_providers', { providers });
      // Notify owner when toggling TO open
      if (!wasOpen && openToConnect) {
        try {
          const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
          const ses = new SESClient({ region: 'us-east-1' });
          await ses.send(new SendEmailCommand({
            Source: 'contact@autismpathways.app',
            Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
            Message: {
              Subject: { Data: '📡 Provider Now Open to Connect' },
              Body: { Text: { Data: `${providers[idx].providerName} (${providers[idx].userEmail}) has turned on Open to Connect.` } }
            }
          }));
        } catch(sesErr) { console.error('[SES] send failed:', sesErr?.name, sesErr?.message, JSON.stringify(sesErr)); }
      }
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not update availability.' }); }
  }

  // GET /api/providers/available  — public directory
  // Returns two arrays: { openToConnect: [...], adminApproved: [...] }
  // openToConnect = ALL self-registered providers (being listed is free). Each
  //   provider's own `openToConnect` field tells the app whether they accept
  //   connection requests (the paid feature) vs. are listed for browsing only.
  // adminApproved = submissions approved by admin — shown in main directory.
  if (path === '/api/providers/available' && method === 'GET') {
    try {
      const qs = event.queryStringParameters || {};
      const filterState = qs.state;
      const filterSpecialty = qs.specialty;
      const filterAudience = qs.audience; // autism | disability | adult; omit = all (legacy)

      // ALL self-registered providers get a free listing (not just those open to connect)
      const regItem = await dbGet('admin_registered_providers');
      const regData = dbParse(regItem) || { providers: [] };
      let openToConnect = (Array.isArray(regData.providers) ? regData.providers : []);

      // Admin-approved submissions — in main directory only, NOT in Open to Connect
      const subItem = await dbGet('admin_provider_submissions');
      const subData = dbParse(subItem) || { submissions: [] };
      let adminApproved = (Array.isArray(subData.submissions) ? subData.submissions : [])
        .filter(s => s.status === 'approved')
        .map(s => ({
          id: s.id,
          submissionId: s.id,
          providerName: s.providerName || s.provider_name || '',
          practiceName: s.practiceName || s.practice_name || null,
          providerType: s.providerType || 'Provider',
          specialty: s.specialty || '',
          state: s.state || '',
          county: s.county || '',
          phone: s.phone || '',
          website: s.website || '',
          description: s.description || '',
          medicaidAccepted: s.medicaidAccepted || false,
          acceptingNew: s.acceptingPatients !== false,
          openToConnect: false,
          tags: s.tags || [],
          approvedAt: s.reviewedAt || s.submittedAt,
          source: 'admin_approved',
        }));

      // Normalise self-registered field names to camelCase
      // Only include verified providers in the live directory
      openToConnect = openToConnect
        .filter(p => p.verificationStatus !== 'rejected')
        .map(p => ({
          id: p.id || p.deviceId,
          deviceId: p.deviceId,
          providerName: p.providerName || p.provider_name || '',
          practiceName: p.practiceName || p.practice_name || null,
          specialty: p.specialty || '',
          state: p.state || '',
          county: p.county || '',
          city: p.city || '',
          phone: p.phone || '',
          website: p.website || '',
          logoUrl: p.logoUrl || null,
          bannerUrl: p.bannerUrl || null,
          hoursText: p.hoursText || null,
          agesServed: p.agesServed || null,
          languages: Array.isArray(p.languages) ? p.languages : [],
          insurances: Array.isArray(p.insurances) ? p.insurances : [],
          acceptingNew: p.acceptingNew !== false,
          medicaidAccepted: p.medicaidAccepted || false,
          telehealth: p.telehealth || false,
          bio: p.bio || null,
          tags: p.tags || [],
          lastSeenAt: p.lastSeenAt || null,
          openToConnect: !!p.openToConnect,
          verificationStatus: p.verificationStatus || 'unverified',
          audiences: (Array.isArray(p.audiences) && p.audiences.length) ? p.audiences : ['autism'],
          source: 'self_registered',
        }));

      if (filterState) {
        openToConnect = openToConnect.filter(p => p.state === filterState);
        adminApproved = adminApproved.filter(p => p.state === filterState);
      }
      if (filterSpecialty) {
        openToConnect = openToConnect.filter(p => p.specialty === filterSpecialty);
        adminApproved = adminApproved.filter(p => p.specialty === filterSpecialty);
      }
      if (filterAudience) {
        openToConnect = openToConnect.filter(p => p.audiences.includes(filterAudience));
        // Admin-approved submissions came in through Autism Pathways, so they
        // serve the autism audience only.
        adminApproved = filterAudience === 'autism' ? adminApproved : [];
      }

      return respond(200, { openToConnect, adminApproved });
    } catch(e) { return respond(500, { error: 'Could not fetch providers.' }); }
  }

  // ── Connection Requests ───────────────────────────────────────────────────────
  // POST /api/connections/send
  // Body: { providerId, providerName, providerSpecialty, providerCounty, requesterName, shareEmail, sharePhone, message }
  // Auth: required (Cognito access token)
  if (path === '/api/connections/send' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Sign in to send a connection request.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { providerId, providerName, providerSpecialty, providerCounty, requesterName, shareEmail, sharePhone, requesterPhone, message, insurance, hasMedicaid, okOutOfPocket, senderEmail: clientSenderEmail, appName: clientAppName } = body;
    if (!providerId || !requesterName) return respond(400, { error: 'providerId and requesterName are required.' });
    // Which app the family used (Autism / Disability / Adult Pathways) — brands all notifications. Defaults keep the current app unchanged.
    const appName = (clientAppName || 'Autism Pathways').toString().slice(0, 40);
    try {
      // Store request under the provider's key so they can retrieve it
      const key = `connection_requests:provider:${providerId}`;
      const item = await dbGet(key);
      const data = dbParse(item) || { requests: [] };
      // Prevent duplicate requests from same user to same provider
      const alreadySent = data.requests.some(r => r.senderSub === user.sub && r.status === 'pending');
      if (alreadySent) return respond(409, { error: 'You already have a pending request with this provider.' });
      const newReq = {
        id: `cr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        providerId,
        providerName: providerName || '',
        providerSpecialty: providerSpecialty || '',
        providerCounty: providerCounty || '',
        senderSub: user.sub,
        // Use client-provided email if given (fixes Apple Sign In private relay addresses)
        senderEmail: clientSenderEmail ? clientSenderEmail.trim() : user.email,
        requesterName: requesterName.trim(),
        shareEmail: !!shareEmail,
        sharePhone: !!sharePhone,
        requesterPhone: sharePhone && requesterPhone ? requesterPhone.trim() : null,
        insurance: insurance ? insurance.trim() : null,
        hasMedicaid: hasMedicaid === true || hasMedicaid === 'true' ? true : hasMedicaid === false || hasMedicaid === 'false' ? false : null,
        okOutOfPocket: okOutOfPocket === true || okOutOfPocket === 'true' ? true : okOutOfPocket === false || okOutOfPocket === 'false' ? false : null,
        message: (message || '').slice(0, 300),
        status: 'pending',
        appName,
        createdAt: new Date().toISOString(),
      };
      data.requests.unshift(newReq);
      if (data.requests.length > 500) data.requests.splice(500);
      await dbPut(key, data);

      // Also store under sender's key so they can see their sent requests
      const sentKey = `connection_requests:sender:${user.sub}`;
      const sentItem = await dbGet(sentKey);
      const sentData = dbParse(sentItem) || { requests: [] };
      sentData.requests.unshift({ ...newReq });
      if (sentData.requests.length > 200) sentData.requests.splice(200);
      await dbPut(sentKey, sentData);

            // SES notification to admin + provider
      const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
      const ses = new SESClient({ region: 'us-east-1' });
      // Build insurance/payment summary
      const insuranceLine = newReq.insurance ? `Insurance: ${newReq.insurance}` : 'Insurance: Not provided';
      const medicaidLine = newReq.hasMedicaid === true ? 'Medicaid: Yes' : newReq.hasMedicaid === false ? 'Medicaid: No' : 'Medicaid: Not specified';
      const oop = newReq.okOutOfPocket === true ? 'Open to private pay: Yes' : newReq.okOutOfPocket === false ? 'Open to private pay: No' : 'Open to private pay: Not specified';
      const contactLine = shareEmail ? `Contact preference: Email (${newReq.senderEmail})` : sharePhone ? `Contact preference: Phone (${newReq.requesterPhone || 'not provided'})` : 'Contact preference: Neither (family will wait for provider to reach out)';
      const emailBody = [
        `A family has sent a connection request through ${appName}.`,
        ``,
        `FAMILY INFO`,
        `Name: ${requesterName}`,
        `${contactLine}`,
        ``,
        `INSURANCE & PAYMENT`,
        insuranceLine,
        medicaidLine,
        oop,
        ``,
        `REQUEST DETAILS`,
        `To Provider: ${providerName || providerId}`,
        `Specialty: ${providerSpecialty || 'N/A'}`,
        `County: ${providerCounty || 'N/A'}`,
        `Message: ${message || '(none)'}`,
        `Time: ${new Date().toISOString()}`,
      ].join('\n');
      try {
        await ses.send(new SendEmailCommand({
          Source: 'contact@autismpathways.app',
          Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
          Message: {
            Subject: { Data: `[AP] New Connection Request — ${requesterName} → ${providerName || providerId}` },
            Body: { Text: { Data: emailBody } }
          }
        }));
      } catch(sesErr) { console.error('[SES] connection send notification failed:', sesErr?.message); }
      // Push notification to the provider (look up their push token by deviceId)
      try {
        const regItem2 = await dbGet('admin_registered_providers');
        const regData2 = dbParse(regItem2) || { providers: [] };
        const providerReg = (regData2.providers || []).find(p => p.deviceId === providerId || (p.previousDeviceIds || []).includes(providerId));
        if (providerReg) {
          const provPushItem = await dbGet(`push_token:${providerReg.userSub}`);
          const provPushData = dbParse(provPushItem);
          if (provPushData?.token) {
            await fetch('https://exp.host/--/api/v2/push/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Accept-Encoding': 'gzip, deflate' },
              body: JSON.stringify([{ to: provPushData.token, title: '🤝 New Connection Request', body: `${requesterName} has sent you an introduction request. Tap to review.`, sound: 'default', priority: 'high' }]),
            });
          }
        }
      } catch(pushErr) { console.error('[Push] provider push failed:', pushErr?.message); }
      return respond(200, { success: true, request: newReq });
    } catch(e) { console.error('connections/send error:', e); return respond(500, { error: 'Could not send request.' }); }
  }

  // GET /api/connections/received?providerId=X
  // Returns all connection requests received by a provider
  // Auth: required
  if (path === '/api/connections/received' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    const qs = event.queryStringParameters || {};
    const providerId = qs.providerId;
    if (!providerId) return respond(400, { error: 'providerId query param required.' });
    try {
      // Look up requests under the passed providerId (deviceId)
      const key = `connection_requests:provider:${providerId}`;
      const item = await dbGet(key);
      const data = dbParse(item) || { requests: [] };
      let allRequests = data.requests || [];

      // Also look up by the provider's registered deviceId via userSub
      // (handles case where provider reinstalled app and got a new deviceId,
      //  or where the passed providerId doesn't match the stored deviceId)
      try {
        const regItem = await dbGet('admin_registered_providers');
        const regData = dbParse(regItem) || { providers: [] };
        const regProvider = (regData.providers || []).find(p => p.userSub === user.sub);
        if (regProvider) {
          // Build a list of all deviceIds to check (current + all historical)
          const allDeviceIds = [
            regProvider.deviceId,
            ...(regProvider.previousDeviceIds || [])
          ].filter(did => did && did !== providerId);
          for (const altDid of allDeviceIds) {
            const altKey = `connection_requests:provider:${altDid}`;
            const altItem = await dbGet(altKey);
            const altData = dbParse(altItem) || { requests: [] };
            if (altData.requests && altData.requests.length > 0) {
              const existingIds = new Set(allRequests.map(r => r.id));
              for (const r of altData.requests) {
                if (!existingIds.has(r.id)) allRequests.push(r);
              }
            }
          }
        }
      } catch(lookupErr) { console.error('[connections/received] userSub lookup error:', lookupErr?.message); }

      // Reveal contact info only for accepted requests
      const requests = allRequests.map(r => {
        if (r.status !== 'accepted') {
          // Strip contact details from pending/declined
          const { senderEmail, requesterPhone, ...safe } = r;
          return safe;
        }
        return r; // accepted: return full record including senderEmail + requesterPhone
      });
      return respond(200, requests);
    } catch(e) { return respond(500, { error: 'Could not fetch requests.' }); }
  }

  // PUT /api/connections/respond
  // Body: { requestId, providerId, status: 'accepted' | 'declined' }
  // Auth: required
  if (path === '/api/connections/respond' && method === 'PUT') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { requestId, providerId, status, denialReason } = body;
    if (!requestId || !providerId || !['accepted', 'declined'].includes(status)) {
      return respond(400, { error: 'requestId, providerId, and status (accepted|declined) are required.' });
    }
    try {
      const respondedAt = new Date().toISOString();
      // Update in provider's received list
      // First try the passed providerId, then fall back to the registered deviceId
      // (handles the case where the provider signed out/reinstalled and got a new deviceId)
      let key = `connection_requests:provider:${providerId}`;
      let item = await dbGet(key);
      let data = dbParse(item) || { requests: [] };
      let idx = data.requests.findIndex(r => r.id === requestId);
      if (idx === -1) {
        // Try the registered deviceId for this provider's userSub
        try {
          const regItem = await dbGet('admin_registered_providers');
          const regData = dbParse(regItem) || { providers: [] };
          const regProvider = (regData.providers || []).find(p => p.userSub === user.sub);
          if (regProvider) {
            const allDeviceIds = [
              regProvider.deviceId,
              ...(regProvider.previousDeviceIds || [])
            ].filter(did => did && did !== providerId);
            for (const altDid of allDeviceIds) {
              const altKey = `connection_requests:provider:${altDid}`;
              const altItem = await dbGet(altKey);
              const altData = dbParse(altItem) || { requests: [] };
              const altIdx = altData.requests.findIndex(r => r.id === requestId);
              if (altIdx !== -1) {
                key = altKey;
                data = altData;
                idx = altIdx;
                break;
              }
            }
          }
        } catch(lookupErr) { console.error('[connections/respond] userSub lookup error:', lookupErr?.message); }
      }
      if (idx === -1) return respond(404, { error: 'Request not found.' });
      const updatedReq = { ...data.requests[idx], status, respondedAt, ...(denialReason ? { denialReason } : {}) };
      const appName = updatedReq.appName || 'Autism Pathways';
      data.requests[idx] = updatedReq;
      await dbPut(key, data);
      // Update in sender's sent list
      const senderSub = updatedReq.senderSub;
      const senderEmail = updatedReq.senderEmail;
      if (senderSub) {
        const sentKey = `connection_requests:sender:${senderSub}`;
        const sentItem = await dbGet(sentKey);
        const sentData = dbParse(sentItem) || { requests: [] };
        const sIdx = sentData.requests.findIndex(r => r.id === requestId);
        if (sIdx !== -1) {
          sentData.requests[sIdx] = { ...sentData.requests[sIdx], status, respondedAt, ...(denialReason ? { denialReason } : {}) };
          await dbPut(sentKey, sentData);
        }
      }
      // Notify parent by email when provider accepts or declines
      if (status === 'accepted' && senderEmail) {
        try {
          const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
          const ses = new SESClient({ region: 'us-east-1' });
          const providerDisplay = updatedReq.providerName || providerId;
          await ses.send(new SendEmailCommand({
            Source: 'contact@autismpathways.app',
            Destination: { ToAddresses: [senderEmail] },
            Message: {
              Subject: { Data: `✅ ${providerDisplay} accepted your connection request on ${appName}` },
              Body: { Text: { Data: [
                `Hi ${updatedReq.requesterName || 'there'},`,
                '',
                `Great news! ${providerDisplay} has accepted your connection request. Their team will be in touch soon.`,
                '',
                'Open the app and go to My Connections to see their contact details.',
                '',
                `— The ${appName} Team`,
              ].join('\n') } }
            }
          }));
        } catch(sesErr) { console.error('[SES] parent accept notification failed:', sesErr?.message); }
      }
      // Notify parent by email when provider declines
      if (status === 'declined' && senderEmail) {
        try {
          const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
          const ses = new SESClient({ region: 'us-east-1' });
          const providerDisplay = updatedReq.providerName || providerId;
          const reasonLine = denialReason ? `\nReason: ${denialReason}` : '';
          await ses.send(new SendEmailCommand({
            Source: 'contact@autismpathways.app',
            Destination: { ToAddresses: [senderEmail] },
            Message: {
              Subject: { Data: `Update on your connection request to ${providerDisplay}` },
              Body: { Text: { Data: [
                `Hi ${updatedReq.requesterName || 'there'},`,
                '',
                `${providerDisplay} has declined your connection request.${reasonLine}`,
                '',
                'Please pick a different provider — keep browsing the directory to find a great fit.',
                '',
                `— The ${appName} Team`,
              ].join('\n') } }
            }
          }));
        } catch(sesErr) { console.error('[SES] parent decline notification failed:', sesErr?.message); }
      }
      // Push notification to the requester (parent) when provider responds
      if (senderSub) {
        try {
          const senderPushItem = await dbGet(`push_token:${senderSub}`);
          const senderPushData = dbParse(senderPushItem);
          if (senderPushData?.token) {
            const providerDisplay = updatedReq.providerName || providerId;
            const pushTitle = status === 'accepted'
              ? `✅ ${providerDisplay} accepted your request!`
              : `Update from ${providerDisplay}`;
            const pushBody = status === 'accepted'
              ? 'Their team will be in touch. Tap to see their contact details.'
              : 'Please pick a different provider. Tap to keep browsing.';
            await fetch('https://exp.host/--/api/v2/push/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Accept-Encoding': 'gzip, deflate' },
              body: JSON.stringify([{ to: senderPushData.token, title: pushTitle, body: pushBody, sound: 'default', priority: 'high' }]),
            });
          }
        } catch(pushErr) { console.error('[Push] parent push failed:', pushErr?.message); }
      }
      // Build response — include contact info for provider if accepted
      const responsePayload = { success: true, status, respondedAt };
      if (status === 'accepted') {
        responsePayload.contactInfo = {
          requesterName: updatedReq.requesterName,
          shareEmail: updatedReq.shareEmail,
          sharePhone: updatedReq.sharePhone,
          email: updatedReq.shareEmail ? updatedReq.senderEmail : null,
          phone: updatedReq.sharePhone ? updatedReq.requesterPhone : null,
          insurance: updatedReq.insurance || null,
          hasMedicaid: updatedReq.hasMedicaid,
          okOutOfPocket: updatedReq.okOutOfPocket,
          message: updatedReq.message || null,
        };
      }
      return respond(200, responsePayload);
    } catch(e) { console.error('connections/respond error:', e); return respond(500, { error: 'Could not update request.' }); }
  }

  // GET /api/connections/sent
  // Returns all connection requests sent by the authenticated user
  // Auth: required
  if (path === '/api/connections/sent' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    try {
      const key = `connection_requests:sender:${user.sub}`;
      const item = await dbGet(key);
      const data = dbParse(item) || { requests: [] };
      return respond(200, data.requests || []);
    } catch(e) { return respond(500, { error: 'Could not fetch sent requests.' }); }
  }

  // PUT /api/admin/providers/:id/verify  — approve or reject provider verification
  if (path.match(/^\/api\/admin\/providers\/[^/]+\/verify$/) && method === 'PUT') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const provId = path.split('/')[4];
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { verificationStatus } = body;
    if (!['verified', 'rejected'].includes(verificationStatus)) return respond(400, { error: 'verificationStatus must be verified or rejected.' });
    try {
      const item = await dbGet('admin_registered_providers');
      const data = dbParse(item) || { providers: [] };
      const idx = data.providers.findIndex(p => p.id === provId);
      if (idx === -1) return respond(404, { error: 'Provider not found.' });
      data.providers[idx] = { ...data.providers[idx], verificationStatus, verifiedAt: new Date().toISOString() };
      await dbPut('admin_registered_providers', { providers: data.providers });
      // Notify provider by email
      const provEmail = data.providers[idx].userEmail;
      const provName = data.providers[idx].practiceName || data.providers[idx].providerName || 'your practice';
      if (provEmail) {
        try {
          const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
          const ses = new SESClient({ region: 'us-east-1' });
          const subject = verificationStatus === 'verified'
            ? `✅ Your Autism Pathways provider profile is verified!`
            : `Update on your Autism Pathways verification request`;
          const bodyText = verificationStatus === 'verified'
            ? [`Hi,`, '', `Great news! ${provName} has been verified on Autism Pathways. Your profile is now live in the provider directory and families can send you connection requests.`, '', '— The Autism Pathways Team']
            : [`Hi,`, '', `We were unable to verify the credentials submitted for ${provName}. Please update your profile with valid credentials (NPI number, EIN, or a credential photo) and resubmit.`, '', 'If you have questions, reply to this email.', '', '— The Autism Pathways Team'];
          await ses.send(new SendEmailCommand({
            Source: 'contact@autismpathways.app',
            Destination: { ToAddresses: [provEmail] },
            Message: { Subject: { Data: subject }, Body: { Text: { Data: bodyText.join('\n') } } }
          }));
        } catch(sesErr) { console.error('[SES] verify notify failed:', sesErr?.message); }
      }
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not update verification.' }); }
  }

  // GET /api/providers/search?q=query  — search directory listings for claim flow
  if (path === '/api/providers/search' && method === 'GET') {
    const qs = event.queryStringParameters || {};
    const q = (qs.q || '').toLowerCase().trim();
    if (!q || q.length < 2) return respond(400, { error: 'Query must be at least 2 characters.' });
    try {
      // Search admin_provider_submissions (the main directory)
      const subItem = await dbGet('admin_provider_submissions');
      const subData = dbParse(subItem) || { submissions: [] };
      const results = (Array.isArray(subData.submissions) ? subData.submissions : [])
        .filter(s => {
          const name = (s.providerName || s.provider_name || '').toLowerCase();
          const practice = (s.practiceName || s.practice_name || '').toLowerCase();
          return name.includes(q) || practice.includes(q);
        })
        .slice(0, 20)
        .map(s => ({
          id: s.id,
          name: s.practiceName || s.practice_name || s.providerName || s.provider_name || '',
          specialty: s.specialty || '',
          state: s.state || '',
          city: s.city || '',
          phone: s.phone || '',
          website: s.website || '',
        }));
      return respond(200, { results });
    } catch(e) { return respond(500, { error: 'Search failed.' }); }
  }

  // POST /api/providers/claim  — provider claims an existing directory listing
  if (path === '/api/providers/claim' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { listingId, listingName, verificationInfo, claimantEmail } = body;
    if (!listingId || !verificationInfo) return respond(400, { error: 'listingId and verificationInfo are required.' });
    try {
      const claimDoc = {
        id: `claim_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
        listingId,
        listingName: listingName || '',
        claimantSub: user.sub,
        claimantEmail: claimantEmail || user.email,
        verificationInfo,
        status: 'pending_review',
        submittedAt: new Date().toISOString(),
      };
      const item = await dbGet('admin_provider_claims');
      const data = dbParse(item) || { claims: [] };
      data.claims.unshift(claimDoc);
      if (data.claims.length > 500) data.claims.splice(500);
      await dbPut('admin_provider_claims', { claims: data.claims });
      // Notify admin
      try {
        const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
        const ses = new SESClient({ region: 'us-east-1' });
        await ses.send(new SendEmailCommand({
          Source: 'contact@autismpathways.app',
          Destination: { ToAddresses: [ADMIN_ALERT_EMAIL] },
          Message: {
            Subject: { Data: `📋 Provider Claim Request — ${listingName || listingId}` },
            Body: { Text: { Data: [
              `A provider has submitted a claim for an existing directory listing.`,
              '',
              `Listing: ${listingName || listingId}`,
              `Claimant: ${claimantEmail || user.email}`,
              `Verification: ${verificationInfo}`,
              `Submitted: ${claimDoc.submittedAt}`,
              '',
              'Review in Admin Dashboard → Providers tab.',
            ].join('\n') } }
          }
        }));
      } catch(sesErr) { console.error('[SES] claim notify failed:', sesErr?.message); }
      return respond(200, { success: true, claim: claimDoc });
    } catch(e) { return respond(500, { error: 'Could not submit claim.' }); }
  }

  // GET /api/admin/debug/connections?deviceId=X  — TEMP: read raw connection requests for a deviceId
  if (path === '/api/admin/debug/connections' && method === 'GET') {
    const qs = event.queryStringParameters || {};
    const did = qs.deviceId;
    if (!did) {
      // Return all registered providers with their deviceIds
      try {
        const regItem = await dbGet('admin_registered_providers');
        const regData = dbParse(regItem) || { providers: [] };
        return respond(200, { providers: (regData.providers || []).map(p => ({ id: p.id, deviceId: p.deviceId, userSub: p.userSub, userEmail: p.userEmail, providerName: p.providerName, lastSeenAt: p.lastSeenAt })) });
      } catch(e) { return respond(500, { error: e.message }); }
    }
    const isSender = qs.type === 'sender';
    try {
      const key = isSender ? `connection_requests:sender:${did}` : `connection_requests:provider:${did}`;
      const item = await dbGet(key);
      const data = dbParse(item) || { requests: [] };
      return respond(200, { key, count: (data.requests || []).length, requests: (data.requests || []).map(r => ({ id: r.id, status: r.status, requesterName: r.requesterName, senderSub: r.senderSub, providerId: r.providerId, providerName: r.providerName, createdAt: r.createdAt })) });
    } catch(e) { return respond(500, { error: e.message }); }
  }

  // POST /api/admin/debug/migrate-connections  — TEMP: manually migrate connection requests
  // Body: { fromDeviceId, toDeviceId }
  if (path === '/api/admin/debug/migrate-connections' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { fromDeviceId, toDeviceId } = body;
    if (!fromDeviceId || !toDeviceId) return respond(400, { error: 'fromDeviceId and toDeviceId required.' });
    try {
      const oldKey = `connection_requests:provider:${fromDeviceId}`;
      const newKey = `connection_requests:provider:${toDeviceId}`;
      const oldItem = await dbGet(oldKey);
      const oldData = dbParse(oldItem) || { requests: [] };
      const newItem = await dbGet(newKey);
      const newData = dbParse(newItem) || { requests: [] };
      const existingIds = new Set((newData.requests || []).map(r => r.id));
      let migrated = 0;
      for (const r of (oldData.requests || [])) {
        if (!existingIds.has(r.id)) { newData.requests.push(r); migrated++; }
      }
      await dbPut(newKey, newData);
      // Also update the registered provider's deviceId
      const regItem = await dbGet('admin_registered_providers');
      const regData = dbParse(regItem) || { providers: [] };
      const idx = regData.providers.findIndex(p => p.deviceId === fromDeviceId);
      if (idx !== -1) {
        regData.providers[idx].deviceId = toDeviceId;
        await dbPut('admin_registered_providers', { providers: regData.providers });
      }
      return respond(200, { success: true, migrated, from: fromDeviceId, to: toDeviceId });
    } catch(e) { return respond(500, { error: e.message }); }
  }

  // GET /api/admin/providers/claims  — list pending claims for admin review
  if (path === '/api/admin/providers/claims' && method === 'GET') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try {
      const item = await dbGet('admin_provider_claims');
      const data = dbParse(item) || { claims: [] };
      return respond(200, { claims: data.claims || [] });
    } catch(e) { return respond(500, { error: 'Could not fetch claims.' }); }
  }

  // PUT /api/admin/providers/claims/:claimId  — approve or deny a claim
  if (path.startsWith('/api/admin/providers/claims/') && method === 'PUT') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    const claimId = path.split('/').pop();
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { status } = body; // 'approved' | 'denied'
    if (!['approved', 'denied'].includes(status)) return respond(400, { error: 'status must be approved or denied.' });
    try {
      const item = await dbGet('admin_provider_claims');
      const data = dbParse(item) || { claims: [] };
      const idx = data.claims.findIndex(c => c.id === claimId);
      if (idx === -1) return respond(404, { error: 'Claim not found.' });
      data.claims[idx] = { ...data.claims[idx], status, reviewedAt: new Date().toISOString() };
      await dbPut('admin_provider_claims', { claims: data.claims });
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not update claim.' }); }
  }

  // POST /api/admin/register-push-token  (auth required — admin only)
  if (path === '/api/admin/register-push-token' && method === 'POST') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { pushToken } = body;
    if (!pushToken) return respond(400, { error: 'pushToken required.' });
    try {
      // Keep up to 5 admin devices (newest first) so signing in on a second
      // device does not silently stop alerts on the first.
      const existingTok = dbParse(await dbGet('admin_push_tokens').catch(() => null));
      const prior = Array.isArray(existingTok?.tokens) ? existingTok.tokens : [];
      const tokens = [pushToken, ...prior.filter(t => t !== pushToken)].slice(0, 5);
      await dbPut('admin_push_tokens', { tokens, updatedAt: new Date().toISOString() });
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not save push token.' }); }
  }

  // POST /api/push/register  (auth required — any user)
  // Body: { pushToken }
  // Stores the Expo push token keyed by the user's Cognito sub
  if (path === '/api/push/register' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { pushToken } = body;
    if (!pushToken) return respond(400, { error: 'pushToken required.' });
    try {
      await dbPut(`push_token:${user.sub}`, { token: pushToken, updatedAt: new Date().toISOString() });
      return respond(200, { success: true });
    } catch(e) { return respond(500, { error: 'Could not save push token.' }); }
  }

  // ── Provider logo upload (presigned PUT to the public assets bucket) ─────────
  // POST /api/providers/logo-upload-url  Body: { contentType }
  if (path === '/api/providers/logo-upload-url' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    // The app sends { mimeType }, the web portal sends { contentType }. Reading only
    // contentType signed every app upload as JPEG, so PNG uploads were rejected by S3.
    const contentType = String(body.contentType || body.mimeType || 'image/jpeg').toLowerCase();
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(contentType)) {
      return respond(400, { error: 'Please upload a JPG, PNG or WebP image.' });
    }
    const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const ASSETS_BUCKET = 'ap-public-assets-988261628792-us-east-2';
    // kind: 'logo' (square icon) or 'banner' (wide photo across the top of the listing)
    const kind = body.kind === 'banner' ? 'banner' : 'logo';
    const key = `${kind}s/${user.sub}/${kind}_${Date.now()}.${ext}`;
    try {
      const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: ASSETS_BUCKET, Key: key, ContentType: contentType }), { expiresIn: 300 });
      const publicUrl = `https://${ASSETS_BUCKET}.s3.us-east-2.amazonaws.com/${key}`;
      return respond(200, { uploadUrl, publicUrl });
    } catch(e) { console.error('[logo-upload-url] error:', e?.message); return respond(500, { error: 'Could not create upload URL.' }); }
  }

  // ── Safe Space community profile ─────────────────────────────────────────────
  // GET /api/safespace/profile — returns the caller's community profile (or null)
  if (path === '/api/safespace/profile' && method === 'GET') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    const item = await dbGet(`safespace_profile:${user.sub}`);
    return respond(200, { profile: dbParse(item) || null });
  }
  // POST /api/safespace/profile — create/update the caller's community profile
  // Body: { username, avatarEmoji, avatarColor }
  if (path === '/api/safespace/profile' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const username = String(body.username || '').trim().slice(0, 30);
    if (username.length < 2) return respond(400, { error: 'Please choose a name with at least 2 characters.' });
    const profile = {
      username,
      avatarEmoji: String(body.avatarEmoji || '🌸').slice(0, 8),
      avatarColor: String(body.avatarColor || '#E9E3FF').slice(0, 9),
      updatedAt: new Date().toISOString(),
    };
    try { await dbPut(`safespace_profile:${user.sub}`, profile); return respond(200, { success: true, profile }); }
    catch(e) { return respond(500, { error: 'Could not save your profile.' }); }
  }

  // ── Provider logo upload ─────────────────────────────────────────────────────
  // POST /api/providers/logo-upload-url  Body: { mimeType }
  // Returns { uploadUrl, publicUrl } — PUT the image to uploadUrl, then save publicUrl.
  if (path === '/api/providers/logo-upload-url' && method === 'POST') {
    const token = extractBearer(event);
    if (!token) return respond(401, { error: 'Auth required.' });
    let user;
    try { user = await cognitoGetUser(token); } catch(e) { return respond(401, { error: 'Invalid token.' }); }
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const mimeType = String(body.mimeType || 'image/jpeg').toLowerCase();
    const extByType = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const ext = extByType[mimeType];
    if (!ext) return respond(400, { error: 'Logo must be a JPEG, PNG, or WebP image.' });
    const LOGO_BUCKET = 'ap-public-assets-988261628792-us-east-2';
    const key = `logos/${user.sub}/${Date.now()}.${ext}`;
    try {
      // No explicit SSE header here so the client PUT only needs Content-Type;
      // the bucket's default AES-256 encryption still applies to the stored object.
      const uploadUrl = await getSignedUrl(
        s3,
        new PutObjectCommand({ Bucket: LOGO_BUCKET, Key: key, ContentType: mimeType }),
        { expiresIn: 300 }
      );
      const publicUrl = `https://${LOGO_BUCKET}.s3.us-east-2.amazonaws.com/${key}`;
      return respond(200, { uploadUrl, publicUrl });
    } catch(e) { console.error('logo-upload-url error:', e?.message); return respond(500, { error: 'Could not create the upload link.' }); }
  }

  // ── Provider Translator: analyze text (translate jargon / decode intent) ──────
  if (path === '/api/provider-translator/analyze' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const text = (body.text || '').toString().trim();
    const mode = body.mode === 'decode' ? 'decode' : 'translate';
    if (!text) return respond(400, { error: 'No text provided.' });
    if (text.length > 6000) return respond(400, { error: 'That text is too long — please shorten it and try again.' });
    try {
      const result = await callAnthropic({
        system: mode === 'decode' ? DECODE_SYSTEM : TRANSLATE_SYSTEM,
        messages: [{ role: 'user', content: deidentify(text) }],
        maxTokens: 1024
      });
      if (!result) return respond(502, { error: 'No response — please try again.' });
      return respond(200, { result });
    } catch (e) {
      if (e.message === 'NO_API_KEY') return respond(503, { error: 'The translator is temporarily unavailable.' });
      console.error('translator analyze error:', e?.message);
      return respond(502, { error: 'Could not analyze that right now. Please try again.' });
    }
  }

  // ── Provider Translator: OCR a document photo into text (Claude vision) ────────
  if (path === '/api/provider-translator/ocr' && method === 'POST') {
    let body;
    try {
      const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '{}');
      body = JSON.parse(raw);
    } catch(e) { return respond(400, { error: 'Invalid JSON.' }); }
    const imageBase64 = (body.imageBase64 || '').toString();
    if (!imageBase64) return respond(400, { error: 'No image provided.' });
    try {
      const text = await callAnthropic({
        maxTokens: 1500,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: detectImageMediaType(imageBase64), data: imageBase64 } },
            { type: 'text', text: 'Extract all readable text from this document exactly as written. Return ONLY the extracted text, with no commentary or headings. If there is no readable text, return nothing.' }
          ]
        }]
      });
      return respond(200, { text: text || '' });
    } catch (e) {
      if (e.message === 'NO_API_KEY') return respond(503, { error: 'The translator is temporarily unavailable.' });
      console.error('translator ocr error:', e?.message);
      return respond(502, { error: 'Could not read that image. Please try again or paste the text.' });
    }
  }

  // ── Policy Watch: app reads the current verification status ───────────────────
  if (path === '/api/policy/status' && method === 'GET') {
    try {
      const data = dbParse(await dbGet('policy_status')) || { items: [], lastRunAt: null };
      // Never expose an unreviewed AI-flagged note to families. Unapproved flags
      // are shown only as "reviewing"; the specific claim stays hidden until the
      // founder approves it.
      const safe = (data.items || []).map(i => ({
        id: i.id,
        label: i.label,
        lastCheckedAt: i.lastCheckedAt,
        status: (i.status === 'update_flagged' && !i.reviewed) ? 'reviewing' : i.status,
        note: (i.reviewed && i.note) ? i.note : '',
        // Only expose a note's state scope once it's approved, so staged notes
        // never leak. Null means the note applies to all states.
        states: (i.reviewed && Array.isArray(i.states) && i.states.length) ? i.states : null,
      }));
      return respond(200, { items: safe, lastRunAt: data.lastRunAt });
    } catch (e) { return respond(200, { items: [], lastRunAt: null }); }
  }

  // ── Policy Watch: admin runs a check on demand ────────────────────────────────
  if (path === '/api/admin/policy/check' && method === 'POST') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    try { const r = await runPolicyCheck(); return respond(200, r); }
    catch (e) { console.error('policy check error:', e?.message); return respond(500, { error: 'Check failed.' }); }
  }

  // ── Policy Watch: admin posts a status/note instantly (no app release) ────────
  if (path === '/api/admin/policy/note' && method === 'POST') {
    const admin = await verifyAdmin(event);
    if (!admin) return respond(403, { error: 'Admin only.' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return respond(400, { error: 'Invalid JSON.' }); }
    const { id, status, note, states } = body;
    if (!id) return respond(400, { error: 'id required.' });
    try {
      const data = dbParse(await dbGet('policy_status')) || { items: [] };
      const idx = (data.items || []).findIndex(i => i.id === id);
      if (idx < 0) return respond(404, { error: 'Topic not found.' });
      if (status) data.items[idx].status = status;
      if (note !== undefined) data.items[idx].note = String(note).slice(0, 240);
      if (states !== undefined) {
        // Scope this update to specific state codes (e.g. ["VA"]); pass [] or
        // null to clear the scope and show the update to all states.
        data.items[idx].states = (Array.isArray(states) && states.length)
          ? states.map(s => String(s).toUpperCase().trim()).slice(0, 60)
          : null;
      }
      data.items[idx].reviewed = true; // founder-set → approved for families to see
      data.items[idx].lastCheckedAt = new Date().toISOString();
      await dbPut('policy_status', data);
      return respond(200, { item: data.items[idx] });
    } catch (e) { return respond(500, { error: 'Could not update.' }); }
  }

  // ── Promo code redemption (parent premium — e.g. YouTube collab) ──────────────
  // Body: { email, code }. Grants premium (with expiry) to that email; applied
  // in-app on next /api/me. No app update needed since premium is server-side.
  if (path === '/api/promo/redeem' && method === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return respond(400, { error: 'Invalid JSON.' }); }
    const email = (body.email || '').toString().trim().toLowerCase();
    const code  = (body.code || '').toString().trim().toUpperCase();
    if (!email || !code) return respond(400, { error: 'Please enter your email and the code.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return respond(400, { error: 'That doesn\'t look like a valid email — please check it.' });

    const PROMOS = {
      MOMONSPECTRUM: { grantMonths: 3,  validUntil: '2026-08-14T23:59:59Z', maxRedemptions: 50000 },
      COMEBACK:      { grantMonths: 1,  validUntil: '2026-09-30T23:59:59Z', maxRedemptions: 20000 },
      // Hardship grants: assigned by admin on approval, given privately to approved
      // applicants only. Guessable code, so cap is low — rotate if the counter climbs.
      PREMIUM12:     { grantMonths: 12, validUntil: '2027-07-31T23:59:59Z', maxRedemptions: 50 },
    };
    const promo = PROMOS[code];
    if (!promo) return respond(404, { error: 'That code isn\'t valid. Please double-check it and try again.' });
    if (Date.now() > new Date(promo.validUntil).getTime()) return respond(410, { error: 'This code has expired.' });

    try {
      // Per-email dedup marker (small item, no big lists).
      const markerKey = `promo_redeemed:${code}:${email}`;
      if (await dbGet(markerKey)) return respond(200, { success: true, alreadyRedeemed: true, months: promo.grantMonths });

      // Loose redemption counter for the cap (minor races are fine for a promo).
      const counterKey = `promo_counter:${code}`;
      const counter = dbParse(await dbGet(counterKey)) || { count: 0 };
      if ((counter.count || 0) >= promo.maxRedemptions) return respond(410, { error: 'This promo has reached its limit.' });

      // Grant premium (expires in grantMonths), applied in-app on next open.
      const exp = new Date(); exp.setMonth(exp.getMonth() + promo.grantMonths);
      await setPremiumPending(email, `promo_${code}_${Date.now()}`, `promo:${code}`, exp.toISOString());
      await dbPut(markerKey, { email, code, redeemedAt: new Date().toISOString() });
      await dbPut(counterKey, { count: (counter.count || 0) + 1 });

      return respond(200, { success: true, months: promo.grantMonths });
    } catch (e) {
      console.error('promo redeem error:', e?.message);
      return respond(500, { error: 'Something went wrong. Please try again in a moment.' });
    }
  }

  return respond(404, { error: 'Not found.' });
};

// ── Helper: send Expo push notification to admin ──────────────────────────────
// ── Helper: send an Expo push to a single user by their Cognito sub ────────────
async function sendPushToSub(sub, title, body, data) {
  try {
    if (!sub) return;
    const item = await dbGet(`push_token:${sub}`);
    const parsed = dbParse(item);
    if (!parsed?.token) return;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Accept-Encoding': 'gzip, deflate' },
      body: JSON.stringify([{ to: parsed.token, title, body, sound: 'default', priority: 'high', ...(data ? { data } : {}) }]),
    });
    console.log('[Push] sendPushToSub result:', JSON.stringify(await res.json()).slice(0, 200));
  } catch(e) { console.error('[Push] sendPushToSub failed:', e?.message); }
}

async function sendAdminPush(title, body) {
  try {
    // Use the shared dbGet helper which uses the correct TABLE constant
    const item = await dbGet('admin_push_tokens');
    const stored = dbParse(item);
    if (!stored) return;
    const tokens = stored.tokens || [];
    if (!tokens.length) return;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Accept-Encoding': 'gzip, deflate' },
      body: JSON.stringify(tokens.map(to => ({ to, title, body, sound: 'default', priority: 'high' }))),
    });
    const result = await res.json();
    console.log('[Push] sendAdminPush result:', JSON.stringify(result).slice(0, 200));
  } catch(e) { console.error('[Push] sendAdminPush failed:', e?.message); }
}
