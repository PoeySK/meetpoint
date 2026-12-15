import { validateEnvironment } from './environment';

describe('deployment environment', () => {
  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://test:test@postgres:5432/test',
    SOLVER_BASE_URL: 'http://solver:4000',
    CLIENT_ORIGIN: 'https://meet.example.com',
  };
  it('preserves local defaults and accepts explicit production settings', () => {
    expect(validateEnvironment({})).toEqual({});
    expect(validateEnvironment(production)).toEqual(production);
  });
  it.each(['DATABASE_URL', 'SOLVER_BASE_URL', 'CLIENT_ORIGIN'])(
    'requires %s in production',
    (name) => {
      expect(() =>
        validateEnvironment({ ...production, [name]: undefined })
      ).toThrow(name);
    }
  );
  it('accepts a private proxy credential when supplied by Compose', () => {
    expect(() =>
      validateEnvironment({
        ...production,
        API_PROXY_SHARED_SECRET: 'a'.repeat(64),
      })
    ).not.toThrow();
  });
  it('uses the Vercel deployment origin and requires the private API credential', () => {
    const preview = {
      ...production,
      VERCEL: '1',
      VERCEL_URL: 'meetpoint-preview.vercel.app',
      CLIENT_ORIGIN: undefined,
    };
    expect(() => validateEnvironment(preview)).toThrow(
      'API_PROXY_SHARED_SECRET'
    );
    expect(
      validateEnvironment({
        ...preview,
        API_PROXY_SHARED_SECRET: 'a'.repeat(64),
      })
    ).toMatchObject({ CLIENT_ORIGIN: 'https://meetpoint-preview.vercel.app' });
  });
  it.each([
    ['API_PROXY_SHARED_SECRET', ''],
    ['API_PROXY_SHARED_SECRET', 'short-test-value'],
    ['DATABASE_URL', 'http://private:secret@postgres/db'],
    ['DATABASE_URL', 'postgresql://test:test@postgres'],
    ['CLIENT_ORIGIN', 'http://meet.example.com'],
    ['CLIENT_ORIGIN', 'https://meet.example.com/path'],
    ['SERVER_PORT', '3001oops'],
    ['SERVER_PORT', '65536'],
    ['CALCULATION_JOB_LEASE_MS', '0'],
    ['SOLVER_RESPONSE_TIMEOUT_MS', 'NaN'],
  ])('rejects invalid %s without exposing its value', (name, value) => {
    expect(() => validateEnvironment({ ...production, [name]: value })).toThrow(
      `Invalid environment variable: ${name}`
    );
  });
});
