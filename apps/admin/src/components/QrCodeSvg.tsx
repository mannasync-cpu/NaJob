import { BVODAC_PALETTE } from "@xjobs/config";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

export interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeSvg({
  value,
  size = 196,
  label = "Authenticator QR Code",
}: QrCodeSvgProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);

    void QRCode.toString(value, {
      type: "svg",
      width: size,
      margin: 2,
      color: {
        dark: BVODAC_PALETTE.navy,
        light: BVODAC_PALETTE.white,
      },
    })
      .then((markup) => {
        if (active) {
          setSvgMarkup(markup);
        }
      })
      .catch(() => {
        if (active) {
          setError("Unable to generate QR code SVG. Use the manual Base32 secret below.");
        }
      });

    return () => {
      active = false;
    };
  }, [size, value]);

  if (error) {
    return (
      <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-4 text-xs text-[#D52D3A]">
        {error}
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={label}
      data-testid="mfa-qr-code"
      className="inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3 shadow-xs"
      style={{ width: size + 24, height: size + 24 }}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}
