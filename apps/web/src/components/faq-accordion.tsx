"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn } from "./ui/client-ui";

export interface FaqItem {
  question: string;
  answer: string;
}

export function FaqAccordion({ items }: { items: FaqItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-white">
      {items.map((item, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div key={item.question}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-medium text-navy hover:bg-surface-muted"
            >
              <span>{item.question}</span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 text-slate transition-transform",
                  isOpen && "rotate-180 text-crimson",
                )}
              />
            </button>
            {isOpen ? (
              <div className="border-t border-border bg-surface-muted/50 px-5 py-4 text-sm text-ink">
                {item.answer}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
