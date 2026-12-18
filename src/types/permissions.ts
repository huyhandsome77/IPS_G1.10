export type PermissionScopeType = "ALL" | "SELF" | "DEPARTMENT" | "DEPARTMENT_TREE" | "LOCATION" | "LOCATION_TREE";

export interface ManagedUser {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  hasLogin: boolean;
}

export interface ManagedMembership {
  id: string;
  roleCode: string;
  roleName: string;
  active: boolean;
  expiresAt: string | null;
  permissions: { code: string; name: string; scopes: PermissionScopeType[] }[];
}

export interface ManagedGrant {
  id: string;
  permission: string;
  name: string;
  roleCode: string;
  scope: PermissionScopeType;
  departmentId: string | null;
  locationId: string | null;
  expiresAt: string | null;
  effective: boolean;
}

export interface AdminPermissionsOverview {
  actorId: string;
  users: ManagedUser[];
  usersTotal: number;
  userPage: number;
  selectedUser: ManagedUser | null;
  memberships: ManagedMembership[];
  grants: ManagedGrant[];
  grantsTotal: number;
  grantPage: number;
  pageSize: number;
  departments: { id: string; name: string }[];
  locations: { id: string; name: string }[];
}

export interface CreatePermissionGrant {
  userRoleId: string;
  permission: string;
  scope: PermissionScopeType;
  departmentId?: string;
  locationId?: string;
  expiresAt?: string;
}
