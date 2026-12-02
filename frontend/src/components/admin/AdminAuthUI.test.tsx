import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminHeader } from "./AdminHeader";
import { AdminLoginForm } from "./AdminLoginForm";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock
  }),
  usePathname: () => "/admin"
}));

describe("Admin Auth UI", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("should render login form and show error on invalid credentials", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Invalid" } }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<AdminLoginForm />);

    const input = screen.getByLabelText("Chave administrativa");
    fireEvent.change(input, { target: { value: "wrong-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Credencial inválida ou sessão expirada."
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("should submit valid credentials and redirect to /admin", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );

    render(<AdminLoginForm />);

    const input = screen.getByLabelText("Chave administrativa");
    fireEvent.change(input, { target: { value: "valid-admin-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin-auth/login",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ apiKey: "valid-admin-key" })
        })
      );
      expect(pushMock).toHaveBeenCalledWith("/admin");
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("should logout from AdminHeader and redirect to /admin/login", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ authenticated: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );

    render(<AdminHeader />);

    expect(screen.getByText("Visão Geral")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin-auth/logout",
        expect.objectContaining({ method: "POST" })
      );
      expect(pushMock).toHaveBeenCalledWith("/admin/login");
      expect(refreshMock).toHaveBeenCalled();
    });
  });
});
