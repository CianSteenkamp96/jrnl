import type { Phone } from './phone';

const encode = (claims: object) => Buffer.from(JSON.stringify(claims)).toString('base64url');

/** OpenAI, and the browser in which the person says yes. */
export async function fakeOpenAi(
  phone: Phone,
  answer = () => 'You planted garlic [#1]. The next day it rained [#2].',
) {
  const { page } = phone;
  const asked: { model: string; instructions: string; input: { role: string; content: string }[] }[] = [];
  const state = { status: 200 };
  let nonce = '';
  await phone.android(() => {
    window.android.answers['Loopback.listen'] = () => ({ port: 5000 });
    window.android.answers['Loopback.open'] = ({ url }: { url: string }) => {
      const back = { code: 'c', client_id: 'oaiapp_1', state: new URL(url).searchParams.get('state') ?? '' };
      return { query: new URLSearchParams(back).toString() };
    };
  });
  await page.route('https://auth.openai.com/**', async (route) => {
    const url = (await phone.calls('Loopback.open')).at(-1)?.url as string;
    nonce = new URL(url).searchParams.get('nonce') ?? '';
    const claims = { iss: 'https://auth.openai.com', aud: 'oaiapp_1', nonce, email: 'me@example.com' };
    await route.fulfill({
      json: {
        access_token: 'a',
        refresh_token: 'r',
        id_token: `x.${encode(claims)}.x`,
        expires_in: 3600,
        scope: 'openid chatgpt.tokens.use.direct',
      },
    });
  });
  await page.route('https://api.openai.com/v1/models', (route) =>
    route.fulfill({
      json: {
        models: [
          { slug: 'big', display_name: 'Big', visibility: 'list' },
          { slug: 'small', display_name: 'Small', visibility: 'list' },
        ],
      },
    }),
  );
  await page.route('https://api.openai.com/v1/responses', async (route) => {
    asked.push(route.request().postDataJSON());
    if (state.status !== 200)
      return route.fulfill({
        status: state.status,
        json: { error: { code: 'subscription_sharing_usage_limit_exceeded' } },
      });
    const events = [
      ...answer()
        .split(/(?<=\s)/)
        .map((delta) => ({ type: 'response.output_text.delta', delta })),
      { type: 'response.completed' },
    ];
    await route.fulfill({
      contentType: 'text/event-stream',
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''),
    });
  });
  return { asked, state };
}
