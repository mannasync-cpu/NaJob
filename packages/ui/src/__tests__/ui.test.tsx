import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
  Skeleton,
  SkeletonCard,
  StatusPill,
  bvodacTailwindPreset,
  resolveStatusTone,
} from "../index.js";

afterEach(() => {
  cleanup();
});

describe("@xjobs/ui BVODAC design system & components", () => {
  it("exposes BVODAC colors and Poppins/Inter fonts in tailwind preset", () => {
    expect(bvodacTailwindPreset.theme.extend.colors.navy.DEFAULT).toBe("#14274E");
    expect(bvodacTailwindPreset.theme.extend.colors.crimson.DEFAULT).toBe("#D52D3A");
    expect(bvodacTailwindPreset.theme.extend.fontFamily.heading[0]).toBe("Poppins");
    expect(bvodacTailwindPreset.theme.extend.fontFamily.sans[0]).toBe("Inter");
  });

  it("renders StatusPill and Alert success states using BVODAC Navy (#14274E / #E8EDF5) with zero green/teal", () => {
    const { container } = render(
      <div>
        <StatusPill status="VERIFIED" />
        <StatusPill status="PENDING_APPROVAL" />
        <StatusPill status="REJECTED" />
        <StatusPill status="DRAFT" />
        <Alert variant="success" title="Payment Verified">
          Your invoice has been issued.
        </Alert>
      </div>,
    );

    expect(resolveStatusTone("VERIFIED")).toBe("positive");
    expect(resolveStatusTone("PAID")).toBe("positive");
    expect(resolveStatusTone("PENDING_APPROVAL")).toBe("warning");
    expect(resolveStatusTone("REJECTED")).toBe("danger");
    expect(resolveStatusTone("DRAFT")).toBe("neutral");

    const verifiedPill = screen.getByText("VERIFIED").closest("span[data-status-tone]");
    expect(verifiedPill?.getAttribute("data-status-tone")).toBe("positive");
    expect(verifiedPill?.className).toContain("bg-[#E8EDF5]");
    expect(verifiedPill?.className).toContain("text-[#14274E]");

    const successAlert = screen.getByRole("status");
    expect(successAlert.className).toContain("bg-[#E8EDF5]");
    expect(successAlert.className).toContain("text-[#14274E]");

    const html = container.innerHTML.toLowerCase();
    expect(html).not.toMatch(/green|teal|emerald|cyan|lime/);
  });

  it("supports accessible Input, Select, Button, Badge, Card, and Alert dismiss", () => {
    const onDismiss = vi.fn();

    render(
      <Card>
        <CardHeader>
          <CardTitle>Employer KYB</CardTitle>
          <Badge variant="navy">BVODAC Verified</Badge>
        </CardHeader>
        <CardContent>
          <Input
            label="CAC RC Number"
            required
            hint="Enter your Corporate Affairs Commission registration number"
            error="CAC number is required"
          />
          <Select
            label="Location"
            placeholder="Select Nigerian state"
            options={[
              { value: "Lagos", label: "Lagos" },
              { value: "Abuja (FCT)", label: "Abuja (FCT)" },
            ]}
          />
          <Alert variant="error" onDismiss={onDismiss}>
            Validation failed
          </Alert>
          <Button variant="primary" isLoading>
            Submitting
          </Button>
        </CardContent>
      </Card>,
    );

    const input = screen.getByLabelText(/CAC RC Number/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(2);

    const submitBtn = screen.getByRole("button", { name: /Submitting/i });
    expect(submitBtn.hasAttribute("disabled")).toBe(true);
    expect(submitBtn.getAttribute("aria-busy")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss alert" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("handles Modal ARIA attributes and Escape key dismissal", () => {
    const onClose = vi.fn();

    render(
      <Modal
        open
        onClose={onClose}
        title="Confirm Account Erasure"
        description="This permanently erases personal data under NDPA 2023."
      >
        <p>Please enter your password to continue.</p>
      </Modal>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("traps Tab focus inside Modal, locks body scroll, restores focus on close, and renders Skeleton & interactive Card", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open Modal";
    document.body.appendChild(trigger);
    trigger.focus();

    const onClose = vi.fn();
    const { rerender, container } = render(
      <div>
        <Card interactive data-testid="interactive-card">
          <CardContent>Hoverable Card</CardContent>
        </Card>
        <Skeleton className="h-4 w-24" />
        <SkeletonCard />
        <Modal
          open
          onClose={onClose}
          title="Focus Trap Test"
          footer={<Button variant="primary">Confirm</Button>}
        >
          <Input label="Notes" />
        </Modal>
      </div>,
    );

    expect(document.body.style.overflow).toBe("hidden");
    expect(screen.getByTestId("interactive-card").className).toContain("hover:-translate-y-0.5");
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(2);

    const closeBtn = screen.getByRole("button", { name: "Close modal" });
    const confirmBtn = screen.getByRole("button", { name: "Confirm" });
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from first focusable element wraps to last focusable element inside Modal
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);

    // Tab from last focusable element wraps back to first focusable element inside Modal
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    // Closing restores body scroll and focus back to trigger
    rerender(
      <div>
        <Modal open={false} onClose={onClose} title="Focus Trap Test">
          <Input label="Notes" />
        </Modal>
      </div>,
    );
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
