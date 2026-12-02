import type { ChannelConnection, ChannelOutboundDispatcher } from "./channel.types.js";

export class HttpChannelOutboundDispatcher implements ChannelOutboundDispatcher {
  async sendText(params: {
    connection: ChannelConnection;
    externalSenderId: string;
    text: string;
  }): Promise<void> {
    const { connection, externalSenderId, text } = params;
    const accessToken = connection.accessToken?.trim();

    if (!accessToken) {
      console.warn(
        JSON.stringify({
          event: "channel_outbound_skipped",
          reason: "missing_access_token",
          channel: connection.channel,
          provider: connection.provider,
          tenantId: connection.tenantId
        })
      );
      return;
    }

    try {
      let url: string;
      let headers: Record<string, string>;
      let body: Record<string, unknown>;

      if (connection.channel === "whatsapp" && connection.provider === "evolution") {
        const baseUrl = connection.apiBaseUrl?.trim().replace(/\/+$/, "");
        const instance = connection.externalAccountId?.trim();
        if (!baseUrl || !instance) {
          console.warn(
            JSON.stringify({
              event: "channel_outbound_skipped",
              reason: "missing_evolution_config",
              tenantId: connection.tenantId
            })
          );
          return;
        }
        url = `${baseUrl}/message/sendText/${encodeURIComponent(instance)}`;
        headers = {
          "Content-Type": "application/json",
          apikey: accessToken
        };
        body = { number: externalSenderId, text };
      } else if (connection.channel === "whatsapp") {
        const phoneId = connection.externalAccountId?.trim();
        if (!phoneId) {
          console.warn(
            JSON.stringify({
              event: "channel_outbound_skipped",
              reason: "missing_whatsapp_phone_id",
              tenantId: connection.tenantId
            })
          );
          return;
        }
        url = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`;
        headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        };
        body = {
          messaging_product: "whatsapp",
          to: externalSenderId,
          type: "text",
          text: { body: text }
        };
      } else if (connection.channel === "instagram") {
        url = "https://graph.facebook.com/v21.0/me/messages";
        headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        };
        body = {
          recipient: { id: externalSenderId },
          message: { text }
        };
      } else {
        url = `https://api.telegram.org/bot${accessToken}/sendMessage`;
        headers = {
          "Content-Type": "application/json"
        };
        body = {
          chat_id: externalSenderId,
          text
        };
      }

      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        console.error(
          JSON.stringify({
            event: "channel_outbound_http_error",
            channel: connection.channel,
            provider: connection.provider,
            tenantId: connection.tenantId,
            status: response.status
          })
        );
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "channel_outbound_network_error",
          channel: connection.channel,
          provider: connection.provider,
          tenantId: connection.tenantId,
          message: error instanceof Error ? error.message : "Unknown error"
        })
      );
    }
  }
}
