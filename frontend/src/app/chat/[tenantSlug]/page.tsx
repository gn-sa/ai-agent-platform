import { ChatWidget } from "@/components/ChatWidget";

interface ChatPageProps {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ embed?: string | string[] }>;
}

export default async function ChatPage({ params, searchParams }: ChatPageProps) {
  const { tenantSlug } = await params;
  const { embed } = await searchParams;
  const isEmbedded = embed === "1" || embed === "true";

  return <ChatWidget tenantSlug={tenantSlug} isEmbedded={isEmbedded} />;
}
