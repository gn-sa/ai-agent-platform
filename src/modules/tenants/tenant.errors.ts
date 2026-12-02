export class TenantNotFoundError extends Error {
  constructor(identifier: string) {
    super(`Tenant not found: ${identifier}`);
    this.name = "TenantNotFoundError";
  }
}

export class TenantInactiveError extends Error {
  constructor(tenantId: string) {
    super(`Tenant is inactive: ${tenantId}`);
    this.name = "TenantInactiveError";
  }
}

export class TenantAlreadyExistsError extends Error {
  constructor(field: "id" | "slug", value: string) {
    super(`Tenant with ${field} "${value}" already exists`);
    this.name = "TenantAlreadyExistsError";
  }
}
