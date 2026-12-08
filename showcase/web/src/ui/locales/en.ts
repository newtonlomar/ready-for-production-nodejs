import type { SecurityHeaderName } from '../types.js';
import type { StationId, ZoneId } from '../../contracts.js';

export interface StationText {
  /** "What it is": at most 60 words. */
  what: string;
  tools: string[];
  /** "How it works here": 3 to 5 bullets. */
  how: string[];
}

export const en = {
  brand: 'Ready for Production Park',
  hud: {
    zones: 'Zones',
    stops: '{done}/{total} stops',
    zoneTitle: '{zone}: {done} of {total} stops done',
    language: 'Language',
    sound: 'Sound is coming soon',
    textMode: 'Text mode',
    textModeHelp: 'Switch between the 3D park and an accessible text version',
    carColor: 'Car color',
    welcomeBack: 'Welcome back, {name}!',
    colors: {
      coral: 'Coral',
      butter: 'Butter',
      mint: 'Mint',
      sky: 'Sky',
      lilac: 'Lilac',
      bubblegum: 'Bubblegum',
    },
  },
  zones: {
    entrance: 'Entrance',
    foundations: 'Foundations',
    speed: 'Speed',
    identity: 'Identity',
    async: 'Async',
    quality: 'Quality',
    operations: 'Operations',
  } satisfies Record<ZoneId, string>,
  stationNames: {
    'main-gate': 'Main Gate',
    'ticket-booth': 'Ticket Booth',
    'park-map': 'Park Map Kiosk',
    lockers: 'Lockers',
    'locker-keys': 'Locker Keys',
    popcorn: 'Popcorn Stand',
    turnstile: 'Turnstile',
    wristband: 'Wristband Station',
    'roller-coaster': 'Roller Coaster',
    'ferris-wheel': 'Ferris Wheel',
    'log-flume': 'Log Flume',
    'safety-inspection': 'Safety Inspection',
    'high-striker': 'High Striker',
    'container-dock': 'Container Dock',
    'control-tower': 'Control Tower',
    'hall-of-fame': 'Hall of Fame',
  } satisfies Record<StationId, string>,
  welcome: {
    title: 'Welcome to the park!',
    pitch:
      'Drive a toy car through an amusement park where every ride teaches one real production tool, and every ride talks to a real backend.',
    controlsTitle: 'How to play',
    drive: 'Drive',
    driveKeys: 'WASD or arrow keys, or the joystick on touch screens',
    interact: 'Visit a stop',
    interactKeys: 'Press E (or tap the prompt) when you are close to a booth',
    real: 'Every stop is live',
    realText:
      'Real requests, real latency, real errors and real headers. Nothing on these rides is faked.',
    start: 'Start the engine',
  },
  prompt: 'Press E / Tap to visit {station}',
  panel: {
    close: 'Close',
    zone: 'Zone',
    tools: 'Tools',
    whatItIs: 'What it is',
    liveDemo: 'Live demo',
    howItWorks: 'How it works here',
    readMore: 'Read more',
    done: 'Stop complete',
    todo: 'Not completed yet',
    soonTitle: 'Under construction',
    soonText:
      'This ride is still being built. Come back soon, the park is opening one attraction at a time.',
    lockedTitle: 'Finish the {zone} first',
    lockedText: 'This zone opens once every stop of the {zone} zone is done. Next up: {station}.',
    lockedGo: 'Go to {station}',
    loading: 'Loading the demo...',
    demoFailed: 'The demo could not start. Please try again.',
  },
  textMode: {
    title: 'Ready for Production Park, text edition',
    intro:
      'Every stop of the park as a plain list. The live demos work here too and call the same real backend.',
    stop: 'Stop {n} of {total}',
  },
  footer: {
    madeFor: 'Made for',
    github: 'GitHub repository',
    template: 'Use this template',
    license: 'License',
    nav: 'Project links',
    heart: 'love',
  },
  card: {
    request: 'Request',
    status: 'Status',
    latency: 'Round trip',
    total: 'total',
    server: 'server',
    requestId: 'Request id',
    body: 'Response body',
    sentBody: 'Request body',
    show: 'Show JSON',
    pending: 'Waiting for the server...',
    networkError: 'The server could not be reached. Is the API running?',
    timeout: 'The server took longer than 8 seconds to answer.',
    invalidResponse: 'The server answered, but not in the shape the contract promises.',
    none: 'n/a',
  },
  timeline: { pending: 'waiting', active: 'in progress', done: 'done', error: 'failed' },
  stations: {
    'main-gate': {
      what: 'Every visitor enters through one gate. In production that gate is a reverse proxy (Caddy) that handles HTTPS and forwards traffic to the API, while Helmet stamps security headers on every response, like a guard checking bags. Knock below and see what the real server says about your connection.',
      tools: ['HTTPS', 'Caddy', 'Helmet'],
      how: [
        'Caddy on the VM terminates TLS and forwards requests to the API on localhost.',
        'The API trusts X-Forwarded-Proto only from the proxy itself (trust proxy = loopback), so visitors cannot fake HTTPS.',
        'Helmet adds the security headers listed below to every response.',
        'The gate endpoint echoes only a whitelist of header names, never anything the visitor sent.',
      ],
    },
    'ticket-booth': {
      what: 'A ticket must have valid fields or the booth refuses it. The API checks every request body with a Zod schema, and invalid data gets a 400 with a stable error shape. Never trust the browser: validate on the server, always.',
      tools: ['REST', 'Zod', 'HTTP status codes'],
      how: [
        'POST /api/v1/tickets parses the body with the same Zod schema the web app imports from the shared package.',
        'Names are trimmed, NFC-normalized and limited to letters, spaces, hyphens, apostrophes and dots.',
        'Invalid input returns 400 with { error: { code, message, details[] } }, so clients can show precise messages.',
        'The body limit is 16 KB, so oversized payloads are rejected early.',
      ],
    },
    'park-map': {
      what: 'The map lists every route of the park. OpenAPI is a machine-readable description of an API: paths, methods, inputs and outputs. Swagger UI turns it into a clickable, try-it-yourself page, and the same file can generate clients and tests.',
      tools: ['OpenAPI 3.1', 'Swagger UI'],
      how: [
        'The OpenAPI document is generated from the same Zod schemas that validate requests, so docs cannot drift from code.',
        'GET /openapi.json serves the raw document; the list below is read from it live.',
        'GET /docs serves Swagger UI with scripts from the API itself, which keeps the CSP strict.',
        'A future Rust API only has to honor the same contract to replace this one.',
      ],
    },
    lockers: {
      what: 'Park lockers keep your stuff safe, and it is still there when you come back. Here your nickname and car color are saved in PostgreSQL, a real database, so a page reload does not lose them. The query sends the SQL and your values separately, which is what stops SQL injection.',
      tools: ['PostgreSQL', 'Migrations', 'Parametrized SQL'],
      how: [
        'PUT /api/v1/lockers/me runs one INSERT ... ON CONFLICT DO UPDATE: the first save creates your locker, later saves update it.',
        'Your visitor id comes from a signed HttpOnly cookie, so JavaScript on the page can neither read nor forge it.',
        'SQL text and values travel to Postgres separately ($1, $2, $3), so a nickname can never turn into SQL.',
        'The table has CHECK constraints too, so even a bug in the API could not store a broken color.',
      ],
    },
    'locker-keys': {
      what: "Your key only opens your locker. Postgres Row-Level Security attaches a rule to the table itself: every query is silently limited to rows whose visitor_id matches the key the API sets for that request. Try to open Parky's locker and watch the database say nothing.",
      tools: ['Row-Level Security', 'PostgreSQL policies'],
      how: [
        'For every request the API opens a transaction and sets app.visitor_id (your key) with set_config(..., true), so it lives only until commit.',
        'The policy visitor_isolation filters every read and checks every write against that key.',
        'FORCE ROW LEVEL SECURITY applies the rule even to the table owner, and the API connects as park_api: not a superuser, no BYPASSRLS.',
        'It fails closed: with no key set the value is NULL, and NULL matches no rows.',
        'The API also refuses to answer if a foreign row ever came back.',
      ],
    },
  } satisfies Record<
    'main-gate' | 'ticket-booth' | 'park-map' | 'lockers' | 'locker-keys',
    StationText
  >,
  links: {
    repoApi: 'Repo: showcase/api',
    helmet: 'Helmet docs',
    mdnHeaders: 'MDN: HTTP security headers',
    caddy: 'Caddy: automatic HTTPS',
    zod: 'Zod docs',
    mdnStatus: 'MDN: HTTP status codes',
    openapi: 'OpenAPI specification',
    pgUpsert: 'PostgreSQL: INSERT ... ON CONFLICT',
    owaspSql: 'OWASP: preventing SQL injection',
    nodePg: 'node-postgres: parameterized queries',
    repoMigrations: 'Repo: showcase/api/migrations',
    pgRls: 'PostgreSQL: Row Security Policies',
    swagger: 'Swagger UI',
  },
  demo: {
    gate: {
      knock: 'Knock on the gate',
      knockAgain: 'Knock again',
      steps: ['Knocking on the gate', 'Guard checks your bag', 'Welcome in'],
      protocol: 'Protocol',
      tls: 'TLS',
      http: 'HTTP version',
      noTls: 'none',
      headersTitle: 'Security headers on this response',
      headersEmpty: 'No security headers were reported.',
      httpNote:
        'You are on plain HTTP (a local dev setup), so there is no TLS. In production Caddy serves HTTPS in front of the API.',
      headers: {
        'content-security-policy':
          'Tells the browser which scripts, styles and images may load, which blocks most injected code.',
        'cross-origin-opener-policy':
          'Isolates this page from other windows, so they cannot reach into it.',
        'cross-origin-resource-policy': 'Stops other sites from embedding our resources.',
        'origin-agent-cluster':
          'Asks the browser to keep this origin in its own isolated process group.',
        'referrer-policy': 'Controls how much of the page URL leaks to other sites.',
        'strict-transport-security':
          'Forces browsers to use HTTPS for a long time after the first visit.',
        'x-content-type-options': 'Stops the browser from guessing file types (MIME sniffing).',
        'x-dns-prefetch-control':
          'Disables speculative DNS lookups that reveal which links you might click.',
        'x-download-options':
          'Legacy Internet Explorer: keeps downloads from opening inside the site context.',
        'x-frame-options': 'Blocks other sites from framing this one (clickjacking).',
        'x-permitted-cross-domain-policies':
          'Forbids Flash and PDF plugins from loading data across domains.',
        'x-xss-protection':
          'Set to 0 on purpose: the old XSS filter had bugs, and CSP does the real job.',
      } satisfies Record<SecurityHeaderName, string>,
    },
    ticket: {
      name: 'Visitor name',
      namePlaceholder: 'Ada Lovelace',
      rides: 'Rides (1 to 10)',
      submit: 'Get my ticket',
      broken: 'Send a broken ticket',
      note: 'Browser validation is switched off on purpose, so the server gets to say no.',
      sending: 'Sending...',
      goodTitle: 'Valid ticket issued',
      badTitle: 'The booth refused this ticket',
      ticketRides: '{n} rides',
      brokenWhy:
        'We sent a one-letter name and 99 rides. Zod checked every field and reported each problem with its path, so the client knows exactly what to fix.',
      ownWhy:
        'Your ticket did not pass validation. The server explains each field below. Watch: we will now fill in a valid example and send it, the right way.',
      autofill: 'Sending a valid example in a moment...',
      seenOk: 'Valid ticket',
      seenBad: 'Validation error',
      networkBad:
        'No answer from the booth, so nothing to validate. Check that the API is running.',
      detailsTitle: 'What the server found',
      lessonTitle: 'Why validate on the server?',
      lesson:
        'Anyone can skip your form and call the API directly. The server is the only place a rule is truly enforced.',
      codeTitle: 'The rule, in Zod',
    },
    lockers: {
      nickname: 'Nickname',
      nicknamePlaceholder: 'Captain Zoom',
      colorLabel: 'Car color, from the color picker',
      save: 'Save to my locker',
      check: 'Check my locker',
      inject: 'Try SQL injection',
      note: 'Change the color in the top-right picker, then save: both go into the database.',
      welcomeBack: 'Welcome back, {name}! Your locker was still here.',
      saved: 'Saved in PostgreSQL',
      found: 'Found in PostgreSQL',
      sqlTitle: 'The real SQL',
      paramsTitle: 'Values, sent separately',
      paramsNote:
        'The SQL text only contains $1, $2, $3. The values travel in a separate message, so they can never become SQL: that is a parametrized query.',
      timingTitle: 'Where the time went',
      dbTime: 'Database',
      roundTrip: 'Round trip',
      otherTime: 'Network and Node',
      injectWhy:
        'We sent a nickname that looks like an attack. The query is parametrized, so Postgres treated it as plain text and stored it literally.',
      injectStored: 'Stored literally:',
      tableAlive: 'The lockers table is still here: we read your locker back.',
      injectNote: 'Your locker now holds that text. Save again to put your own nickname back.',
      reloadHint:
        'Now the real proof: reload the page, come back and press "Check my locker". It should still be here.',
      reload: 'Reload the page',
      empty: 'No locker yet. Save one first.',
      seenSave: 'Saved',
      seenReload: 'Found after coming back',
      unavailable: 'The database is not available right now. Try again in a moment.',
    },
    keys: {
      try: "Try to open Parky's locker",
      tryAgain: 'Try again',
      parky: 'Parky',
      parkyNote: 'the park mascot, with a real locker',
      locked: 'Locked',
      result: 'What the database returned',
      rows: 'Rows returned',
      found: 'Found',
      code: 'Code',
      sqlTitle: 'The query we ran (the same SELECT as your own locker)',
      policyTitle: 'The rule that said no',
      policyNote:
        "-- Postgres adds this check to every query on lockers.\n-- Parky's row exists, but it does not match your key.",
      existsTitle: 'The row exists. Postgres filtered it.',
      exists:
        'Parky\'s locker is really in the table. But the policy added your key to the query, so the row never left the database. The app did not even get a "forbidden": it got nothing, and cannot tell a locked locker from an empty one.',
      ownTitle: 'What about my own id?',
      own: 'Asking for your own id through this route is refused with 400 OWN_LOCKER: it exists only to show the lock, and your own locker lives at GET /api/v1/lockers/me.',
      serverSays: 'The server says',
      unavailable: 'The database is not available right now. Try again in a moment.',
    },
    map: {
      open: 'Open the map (/docs)',
      routes: 'Routes in this park',
      loading: 'Reading the map...',
      reload: 'Read the map again',
      used: 'You called this',
      empty: 'The map has no routes.',
      count: '{n} routes',
      summary: 'Summary',
    },
  },
};

export type Messages = typeof en;
