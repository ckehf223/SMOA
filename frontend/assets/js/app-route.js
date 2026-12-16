const ROUTE = /^#\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})(?:\?(.*))?$/;

export function legacyRoute(hash) {
  const match = ROUTE.exec(hash);
  return match ? { programId: match[1], query: match[2] || '' } : null;
}

// The home link and an initial visit use exactly the same permission-filtered menu.
export function homeProgramId(menus) {
  return (menus.find(menu => menu.programId === 'dashboard') ?? menus[0])?.programId;
}

export function programPreferenceRoute() {
  const programId = history.state?.smoa?.programId || legacyRoute(location.hash)?.programId;
  return programId ? '#/' + programId : '';
}

export function programLinkAttrs(programId, query = '') {
  return { href: '/', 'data-smoa-program': programId, 'data-smoa-query': new URLSearchParams(query).toString() };
}
