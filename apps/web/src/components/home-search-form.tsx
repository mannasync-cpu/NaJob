"use client";

import { LOCATION_NAMES } from "@xjobs/config";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Input, Select } from "./ui/client-ui";

const QUICK_SEARCH_CHIPS = [
  { label: "Lagos", params: "location=Lagos" },
  { label: "Abuja (FCT)", params: "location=Abuja+%28FCT%29" },
  { label: "Remote", params: "workMode=REMOTE" },
  { label: "FinTech", params: "q=FinTech" },
  { label: "NYSC", params: "employmentType=NYSC" },
] as const;

export function HomeSearchForm() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (location) params.set("location", location);
    const suffix = params.toString();
    router.push(suffix ? `/jobs?${suffix}` : "/jobs");
  }

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        className="grid gap-3 rounded-2xl border border-border bg-white p-4 shadow-[0_12px_32px_rgba(15,30,61,0.28)] ring-1 ring-white/20 sm:grid-cols-[1.5fr_1fr_auto] sm:items-end sm:p-5"
      >
        <Input
          label="Role, skill, or company"
          placeholder="e.g. FinTech Engineer, HSE Officer, NYSC"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          label="Location"
          placeholder="All 36 States, FCT & Remote"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          options={LOCATION_NAMES.map((name) => ({ value: name, label: name }))}
        />
        <Button type="submit" variant="accent" size="lg" className="w-full sm:w-auto">
          <Search aria-hidden="true" className="h-4 w-4" />
          Search Jobs
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-2 text-xs text-white/85">
        <span className="font-medium text-white/70">Popular:</span>
        {QUICK_SEARCH_CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            onClick={() => router.push(`/jobs?${chip.params}`)}
            className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
