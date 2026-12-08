import { ChatWidget } from "@/components/ChatWidget";

interface ChatPageProps {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ embed?: string | string[]; message?: string | string[] }>;
}

export default async function ChatPage({ params, searchParams }: ChatPageProps) {
  const { tenantSlug } = await params;
  const { embed, message } = await searchParams;
  const isEmbedded = embed === "1" || embed === "true";
  const initialMessage = Array.isArray(message) ? message[0] : message;

  return (
    <ChatWidget
      tenantSlug={tenantSlug}
      isEmbedded={isEmbedded}
      initialMessage={initialMessage}
    />
  );
}
