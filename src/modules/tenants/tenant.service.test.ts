import { describe, expect, it } from "vitest";
import { InMemoryTenantRepository } from "./in-memory-tenant.repository.js";
import {
  TenantAlreadyExistsError,
  TenantInactiveError,
  TenantNotFoundError
} from "./tenant.errors.js";
import { TenantService } from "./tenant.service.js";

describe("Tenants module", () => {
  it("should create a tenant and find it by id and slug", async () => {
    const repository = new InMemoryTenantRepository();

    const created = await repository.create({
      name: "Acme Corp",
      slug: "acme-corp"
    });

    expect(created.id).toBeTruthy();
    expect(created.name).toBe("Acme Corp");
    expect(created.slug).toBe("acme-corp");
    expect(created.status).toBe("active");
    expect(created.createdAt).toBeInstanceOf(Date);

    expect(await repository.findById(created.id)).toEqual(created);
    expect(await repository.findBySlug("acme-corp")).toEqual(created);
  });

  it("should prevent creating tenants with duplicate id or slug", async () => {
    const repository = new InMemoryTenantRepository();

    await repository.create({
      id: "tenant-1",
      name: "Acme Corp",
      slug: "acme-corp"
    });

    await expect(
      repository.create({
        id: "tenant-1",
        name: "Other Corp",
        slug: "other-corp"
      })
    ).rejects.toThrow(TenantAlreadyExistsError);

    await expect(
      repository.create({
        name: "Duplicate Slug",
        slug: "acme-corp"
      })
    ).rejects.toThrow(TenantAlreadyExistsError);
  });

  it("should resolve an active tenant by trusted id and slug", async () => {
    const repository = new InMemoryTenantRepository();
    const service = new TenantService(repository);

    const created = await service.createTenant({
      id: "tenant-active",
      name: "Active Client",
      slug: "active-client",
      status: "active"
    });

    await expect(service.resolveById("tenant-active")).resolves.toEqual(created);
    await expect(service.resolveBySlug("active-client")).resolves.toEqual(created);
  });

  it("should throw TenantNotFoundError when tenant does not exist", async () => {
    const repository = new InMemoryTenantRepository();
    const service = new TenantService(repository);

    await expect(service.resolveById("missing-id")).rejects.toThrow(TenantNotFoundError);
    await expect(service.resolveBySlug("missing-slug")).rejects.toThrow(TenantNotFoundError);
  });

  it("should reject inactive tenants when resolving by id or slug", async () => {
    const repository = new InMemoryTenantRepository();
    const service = new TenantService(repository);

    await service.createTenant({
      id: "tenant-inactive",
      name: "Inactive Client",
      slug: "inactive-client",
      status: "inactive"
    });

    await expect(service.resolveById("tenant-inactive")).rejects.toThrow(
      TenantInactiveError
    );
    await expect(service.resolveBySlug("inactive-client")).rejects.toThrow(
      TenantInactiveError
    );
    await expect(service.getById("tenant-inactive")).resolves.toMatchObject({
      id: "tenant-inactive",
      status: "inactive"
    });
    await expect(service.getById("missing-id")).rejects.toThrow(TenantNotFoundError);
  });

  it("should list tenants ordered by createdAt desc", async () => {
    const repository = new InMemoryTenantRepository();
    const service = new TenantService(repository);

    const first = await service.createTenant({
      id: "tenant-1",
      name: "First",
      slug: "first"
    });
    first.createdAt = new Date("2026-01-01T10:00:00.000Z");

    const second = await service.createTenant({
      id: "tenant-2",
      name: "Second",
      slug: "second"
    });
    second.createdAt = new Date("2026-01-02T10:00:00.000Z");

    const list = await service.listTenants();
    expect(list.map((t) => t.id)).toEqual(["tenant-2", "tenant-1"]);
  });

  it("should partially update tenant name and status and throw TenantNotFoundError when missing", async () => {
    const repository = new InMemoryTenantRepository();
    const service = new TenantService(repository);

    const created = await service.createTenant({
      id: "tenant-upd",
      name: "Original Name",
      slug: "original-slug",
      status: "active"
    });

    const renamed = await service.updateTenant(created.id, { name: "Updated Name" });
    expect(renamed.name).toBe("Updated Name");
    expect(renamed.status).toBe("active");
    expect(renamed.slug).toBe("original-slug");

    const deactivated = await service.updateTenant(created.id, { status: "inactive" });
    expect(deactivated.name).toBe("Updated Name");
    expect(deactivated.status).toBe("inactive");

    await expect(
      service.updateTenant("missing-tenant", { name: "Ghost" })
    ).rejects.toThrow(TenantNotFoundError);
  });
});
