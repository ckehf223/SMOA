export const organization = {
  get: (workspace) => workspace,
  regionOf: (workspace, district) => district,
  pathName: (workspace, district) => district,
};
export const codes = { label: (workspace, group, value) => value, preferred: (workspace, group, fallback) => fallback };

export const tree = {
  get: (workspace) => workspace.organization,
  ancestors(org, id) {
    const node = org.nodes.find(item => item.id === id);
    if (!node) return [];
    const parent = node.parentId && org.nodes.find(item => item.id === node.parentId);
    return parent ? [parent, node] : [node];
  },
};
export function phoneKey(value) {
  return String(value || '').replace(/[^0-9]/g, '').replace(/^(?:0082|82)0?(1[016789][0-9]{7,8})$/, '0$1');
}
