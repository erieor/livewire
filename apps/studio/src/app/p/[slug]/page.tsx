import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PlayablePage from "@/components/PlayablePage";

const RUNTIME_URL =
  process.env["NEXT_PUBLIC_RUNTIME_URL"] ?? "http://localhost:8787";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `${slug} — Livewire`,
    description: "A published Livewire graph. Press Play to run it.",
  };
}

export default async function PublishedPage({ params }: Props) {
  const { slug } = await params;

  let published: {
    slug: string;
    name: string;
    graph: unknown;
    payload: string;
    allowedParams: string[];
  } | null = null;

  try {
    const res = await fetch(`${RUNTIME_URL}/published/${slug}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return notFound();
    }
    const data = (await res.json()) as {
      slug: string;
      name: string;
      graph: unknown;
      payload: string;
      allowedParams: string[];
    };
    published = data;
  } catch {
    return notFound();
  }

  if (!published) return notFound();

  return (
    <PlayablePage
      slug={published.slug}
      name={published.name}
      graphRaw={published.graph}
      defaultPayload={published.payload}
      allowedParams={published.allowedParams}
    />
  );
}
