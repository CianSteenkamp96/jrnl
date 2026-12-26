import { DriveError, type DriveFile, type DriveFiles } from '../app/ports';

/** Gives access to the files that JRNL made in Drive. */
export interface Access {
  token(): Promise<string>;
  /** This token no longer works. */
  clear(token: string): Promise<void>;
}
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const JSON_TYPE = { 'Content-Type': 'application/json; charset=UTF-8' };

/** Google Drive over its web API. See https://developers.google.com/workspace/drive/api/reference/rest/v3 */
export class DriveApi implements DriveFiles {
  private current: string | null = null;

  constructor(
    private readonly access: Access,
    private readonly fetch: Fetch = (url, init) => globalThis.fetch(url, init),
  ) {}

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const send = async () => {
      this.current ??= await this.access.token();
      try {
        return await this.fetch(url, {
          ...init,
          headers: { ...init.headers, Authorization: `Bearer ${this.current}` },
        });
      } catch {
        throw new DriveError('offline', 'No connection. JRNL will try again later.');
      }
    };
    let res = await send();
    if (res.status === 401 && this.current) {
      await this.access.clear(this.current);
      this.current = null;
      res = await send();
    }
    if (res.ok) return res;
    if ((await res.text()).includes('storageQuotaExceeded'))
      throw new DriveError('failed', 'Your Google Drive is full.');
    throw new DriveError('failed', `Google Drive gave an error (${res.status}).`);
  }

  /** Ask for access again next time, for instance because another account is used now. */
  forgetAccess() {
    this.current = null;
  }

  async email(): Promise<string> {
    const res = await this.call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    return (await res.json()).user.emailAddress;
  }

  async list(): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams({
        q: 'trashed = false',
        pageSize: '1000',
        fields: 'nextPageToken,files(id,name,createdTime,appProperties)',
        ...(pageToken && { pageToken }),
      });
      const page = await (await this.call(`${FILES}?${query}`)).json();
      for (const { id, name, createdTime, appProperties } of page.files) {
        files.push({ id, name, createdTime, props: appProperties ?? {} });
      }
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return files;
  }

  async read(id: string): Promise<string> {
    return (await this.call(`${FILES}/${id}?alt=media`)).text();
  }

  async createFolder(name: string, appProperties: Record<string, string>): Promise<string> {
    const body = JSON.stringify({ name, appProperties, mimeType: 'application/vnd.google-apps.folder' });
    return (
      await (await this.call(`${FILES}?fields=id`, { method: 'POST', headers: JSON_TYPE, body })).json()
    ).id;
  }

  private async upload(
    method: string,
    path: string,
    details: object,
    type: string,
    body: string,
  ): Promise<string> {
    const boundary = `jrnl-${crypto.randomUUID()}`;
    const part = (t: string, content: string) =>
      `--${boundary}\r\nContent-Type: ${t}; charset=UTF-8\r\n\r\n${content}\r\n`;
    const res = await this.call(`${UPLOAD}${path}?uploadType=multipart&fields=id`, {
      method,
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: `${part('application/json', JSON.stringify(details))}${part(type, body)}--${boundary}--`,
    });
    return (await res.json()).id;
  }

  create({ name, parent, props, type, body }: Parameters<DriveFiles['create']>[0]): Promise<string> {
    return this.upload('POST', '', { name, parents: [parent], appProperties: props }, type, body);
  }
  async update(id: string, { name, props, type, body }: Parameters<DriveFiles['update']>[1]): Promise<void> {
    await this.upload('PATCH', `/${id}`, { name, appProperties: props }, type, body);
  }
  async trash(id: string): Promise<void> {
    await this.call(`${FILES}/${id}`, { method: 'PATCH', headers: JSON_TYPE, body: '{"trashed":true}' });
  }
}
