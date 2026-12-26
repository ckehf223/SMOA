export interface Permission { access: boolean; read: boolean; write: boolean; export: boolean }
export interface DistrictRef { regionCode: string; districtCode: string }
export interface DataScope { type: 'ALL' | 'ORG'; districts: DistrictRef[] }
export interface MenuItem {
  programId: string; name: string; group: string; page: string; module: string; actions: string[]; sortOrder: number;
}
export interface MenuGroup { path: string; sortOrder: number }
export interface Me {
  accountId: string; username: string; displayName: string;
  pkg?: { packageId: string; name: string };
  packageActive: boolean; admin: boolean; noMenu: boolean;
  menus: MenuItem[]; menuGroups: MenuGroup[];
  menuFavorites: string[];
  permissions: Record<string, Permission>;
  dataScope: DataScope;
  actionScopes: Record<string, Record<string, DataScope>>;
  passwordChangeRequired: boolean;
}
