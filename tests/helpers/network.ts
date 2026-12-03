type Responder = (url: string, body: string) => Response;

let responder: Responder | undefined;
export const calls: { url: string; body: string }[] = [];

export const handleFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const call = { url: request.url, body: await request.text() };
  calls.push(call);
  if (!responder) throw new Error(`Unexpected network call: ${call.url}`);
  return responder(call.url, call.body);
};

export function fakeShopify(next: Responder) {
  responder = next;
}

export function resetFetch() {
  responder = undefined;
  calls.length = 0;
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
