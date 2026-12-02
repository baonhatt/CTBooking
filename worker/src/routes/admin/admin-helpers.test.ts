import { describe, it, expect, vi, afterEach } from 'vitest';
import { getCloudHelpers, UPLOAD_FAILED_MESSAGE, UPLOAD_NOT_CONFIGURED_MESSAGE } from './admin-helpers';
import { cloudinarySignedParams, uploadCloudinaryImageDataURI } from '../../utils';

// Cloudinary is never called for real: fetch is stubbed in every test
const env = { CLOUDINARY_CLOUD_NAME: 'cloud', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret' };
const DATA_URI = 'data:image/png;base64,iVBORw0KGgo=';
const CLOUD_URL = 'https://res.cloudinary.com/cloud/image/upload/v1/ctbooking/images/posts/image_a1b2c3.webp';

function stubFetch(answer: { ok: boolean; status?: number; json: any } | Error) {
  const fetchMock = vi.fn(async (_url: string, _init?: any) => {
    if (answer instanceof Error) throw answer;
    return { ok: answer.ok, status: answer.status || (answer.ok ? 200 : 500), json: async () => answer.json } as any;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The fields of the form posted to Cloudinary, as a plain object. */
function postedFields(fetchMock: ReturnType<typeof stubFetch>): Record<string, string> {
  const form = (fetchMock.mock.calls[0] as any)[1].body as FormData;
  const fields: Record<string, string> = {};
  form.forEach((value, name) => {
    fields[name] = String(value);
  });
  return fields;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('uploadCloudinaryImageDataURI: an upload never replaces another file', () => {
  it('asks for a unique file name and no overwrite, and signs exactly what it posts', async () => {
    const fetchMock = stubFetch({ ok: true, json: { secure_url: CLOUD_URL, height: 10 } });

    const result = await uploadCloudinaryImageDataURI(env, DATA_URI, 'ctbooking/images/posts');

    expect(result.url).toBe(CLOUD_URL);
    const fields = postedFields(fetchMock);
    expect(fields.use_filename).toBe('true');
    expect(fields.unique_filename).toBe('true');
    expect(fields.overwrite).toBe('false');
    expect(fields).not.toHaveProperty('public_id');

    // Cloudinary signs every posted parameter except file, api_key and signature
    const { file: _file, api_key: _apiKey, signature, ...signedFields } = fields;
    expect(signature).toBe((await cloudinarySignedParams(env, signedFields)).signature);
  });
});

describe('getCloudHelpers uploader: a failed upload is an error, never a stored data URI', () => {
  const uploader = getCloudHelpers({} as any, env).uploader;

  it('answers the Cloudinary url when the upload works', async () => {
    stubFetch({ ok: true, json: { secure_url: CLOUD_URL } });
    await expect(uploader(DATA_URI, 'ctbooking/images/posts')).resolves.toEqual({ url: CLOUD_URL });
  });

  it('throws a 502 with a message for the user when Cloudinary refuses', async () => {
    stubFetch({ ok: false, status: 400, json: { error: { message: 'Invalid image file' } } });
    await expect(uploader(DATA_URI, 'ctbooking/images/posts')).rejects.toMatchObject({
      statusCode: 502,
      message: UPLOAD_FAILED_MESSAGE
    });
  });

  it('throws a 502 when Cloudinary cannot be reached', async () => {
    stubFetch(new Error('network down'));
    await expect(uploader(DATA_URI, 'ctbooking/images/posts')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('throws a 502 when Cloudinary answers without an image url', async () => {
    stubFetch({ ok: true, json: {} });
    await expect(uploader(DATA_URI, 'ctbooking/images/posts')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('throws a 503 without calling anything when Cloudinary is not configured', async () => {
    const fetchMock = stubFetch({ ok: true, json: { secure_url: CLOUD_URL } });
    const unconfigured = getCloudHelpers({} as any, {}).uploader;
    await expect(unconfigured(DATA_URI, 'ctbooking/images/posts')).rejects.toMatchObject({
      statusCode: 503,
      message: UPLOAD_NOT_CONFIGURED_MESSAGE
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('getCloudHelpers deleter: the delete outlives the response (B27 on preview, 02/12)', () => {
  it('hands the Cloudinary delete to waitUntil, so a caller that does not wait still gets the file deleted', async () => {
    const fetchMock = stubFetch({ ok: true, json: { result: 'ok' } });
    const kept: Promise<unknown>[] = [];
    const context: any = { executionCtx: { waitUntil: (work: Promise<unknown>) => kept.push(work) } };
    getCloudHelpers(context, env).deleter(CLOUD_URL);
    expect(kept).toHaveLength(1);
    await kept[0];
    expect(String((fetchMock.mock.calls[0] as any)[0])).toBe('https://api.cloudinary.com/v1_1/cloud/image/destroy');
    expect(postedFields(fetchMock).public_id).toBe('ctbooking/images/posts/image_a1b2c3');
  });

  it('still deletes, and never throws, without an execution context (tests, scripts) or when Cloudinary refuses', async () => {
    stubFetch(new Error('network down'));
    const context: any = {};
    Object.defineProperty(context, 'executionCtx', {
      get() {
        throw new Error('This context has no ExecutionContext');
      }
    });
    await expect(getCloudHelpers(context, env).deleter(CLOUD_URL)).resolves.toBeUndefined();
  });
});
