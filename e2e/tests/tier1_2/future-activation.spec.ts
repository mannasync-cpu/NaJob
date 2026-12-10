import { describe, expect, it } from 'vitest';
import {
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
} from '../../src/helpers/api-client';
import {
  buildAcademyEnquiry,
  buildCandidateRegistration,
} from '../../src/fixtures/nigerian-data';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractList(data: unknown, candidateKeys: string[]): JsonRecord[] {
  if (Array.isArray(data)) {
    return data.filter(isRecord);
  }
  if (isRecord(data)) {
    for (const key of candidateKeys) {
      const val = data[key];
      if (Array.isArray(val)) {
        return val.filter(isRecord);
      }
    }
  }
  return [];
}

function unwrapSubmission(data: unknown, candidateKeys: string[]): JsonRecord {
  if (!isRecord(data)) {
    throw new Error(`Expected object response for submission, got ${typeof data}`);
  }
  for (const key of candidateKeys) {
    const nested = data[key];
    if (isRecord(nested)) {
      return nested;
    }
  }
  return data;
}

describe('F14: Future-Activation APIs (Academy, HR Solutions, Partnerships)', () => {
  // =========================================================================
  // Tier 1 — Positive Functional Paths (6 tests)
  // =========================================================================

  it('[Tier 1][F14] Academy programs endpoint returns training areas, delivery modes, and certificate-of-participation framing', async () => {
    const client = createApiClient();
    const res = await client.get('/api/v1/academy/programs');
    expect(res.status).toBe(200);

    const programs = extractList(res.data, ['programs', 'items', 'data']);
    expect(programs.length).toBeGreaterThan(0);

    for (const program of programs) {
      expect(typeof program['id']).toBe('string');
      expect((program['id'] as string).length).toBeGreaterThan(0);
      expect(typeof program['slug']).toBe('string');
      expect((program['slug'] as string).length).toBeGreaterThan(0);
      expect(typeof program['title']).toBe('string');
      expect((program['title'] as string).length).toBeGreaterThan(0);
      expect(typeof program['trainingArea']).toBe('string');
      expect(Array.isArray(program['deliveryModes'])).toBe(true);
      expect((program['deliveryModes'] as unknown[]).length).toBeGreaterThan(0);
      expect(typeof program['certificateType']).toBe('string');
      expect(typeof program['accreditationNote']).toBe('string');
    }

    const serialized = JSON.stringify(programs);
    expect(serialized).toMatch(/certificate of (participation|completion)/i);
    expect(serialized).toMatch(/authorized|accreditation|partner/i);
  });

  it('[Tier 1][F14] Academy enquiry and cohort booking endpoints persist submissions and return trackable references', async () => {
    const client = createApiClient();
    const progRes = await client.get('/api/v1/academy/programs');
    expect(progRes.status).toBe(200);

    const programs = extractList(progRes.data, ['programs', 'items', 'data']);
    expect(programs.length).toBeGreaterThan(0);
    const activeProgram =
      programs.find((p) => p['isActive'] !== false) ?? programs[0]!;
    const programId = String(activeProgram['id']);

    const enquirySeed = buildAcademyEnquiry({ programId });
    const enqRes = await client.post('/api/v1/academy/enquiries', {
      programId,
      fullName: enquirySeed.fullName,
      email: enquirySeed.email,
      phone: enquirySeed.phone,
      organisation: enquirySeed.organisation,
      message: enquirySeed.message,
    });
    expect([200, 201]).toContain(enqRes.status);

    const enquiry = unwrapSubmission(enqRes.data, ['enquiry', 'submission', 'data']);
    expect(typeof enquiry['id']).toBe('string');
    expect((enquiry['id'] as string).length).toBeGreaterThan(0);
    expect(enquiry['email']).toBe(enquirySeed.email);
    expect(typeof enquiry['status']).toBe('string');
    expect(['NEW', 'IN_REVIEW', 'SCHEDULED', 'COMPLETED', 'CLOSED']).toContain(
      enquiry['status'],
    );

    const bookId = uniqueId('acad-book');
    const bookingEmail = uniqueEmail('academy-book');
    const bookRes = await client.post('/api/v1/academy/bookings', {
      programId,
      fullName: `Ngozi Eze (${bookId})`,
      email: bookingEmail,
      phone: uniquePhone(),
      organisation: `Lagos FinTech Guild (${bookId})`,
      preferredDate: '2026-12-15',
      participantCount: 12,
      deliveryMode: 'VIRTUAL_LIVE',
      notes: `Corporate cohort booking (${bookId})`,
    });
    expect([200, 201]).toContain(bookRes.status);

    const booking = unwrapSubmission(bookRes.data, ['booking', 'submission', 'data']);
    expect(typeof booking['id']).toBe('string');
    expect((booking['id'] as string).length).toBeGreaterThan(0);
    expect(booking['email']).toBe(bookingEmail);
    expect(booking['participantCount']).toBe(12);
    expect(typeof booking['status']).toBe('string');
  });

  it('[Tier 1][F14] HR Solutions packages endpoint covers SME and large-enterprise HR setup, policies, handbooks, onboarding, performance, and workforce planning', async () => {
    const client = createApiClient();
    const res = await client.get('/api/v1/hr-solutions/packages');
    expect(res.status).toBe(200);

    const packages = extractList(res.data, ['packages', 'items', 'data']);
    expect(packages.length).toBeGreaterThan(0);

    for (const pkg of packages) {
      expect(typeof pkg['id']).toBe('string');
      expect(typeof pkg['slug']).toBe('string');
      expect(typeof pkg['title']).toBe('string');
      expect(['SME', 'ENTERPRISE', 'ALL']).toContain(pkg['targetSegment']);
      expect(Array.isArray(pkg['scopePillars'])).toBe(true);
      expect((pkg['scopePillars'] as unknown[]).length).toBeGreaterThan(0);
    }

    const serialized = JSON.stringify(packages);
    expect(serialized).toMatch(/\bsme\b/i);
    expect(serialized).toMatch(/enterprise/i);
    expect(serialized).toMatch(/setup/i);
    expect(serialized).toMatch(/polic|handbook/i);
    expect(serialized).toMatch(/onboarding/i);
    expect(serialized).toMatch(/performance/i);
    expect(serialized).toMatch(/workforce/i);
  });

  it('[Tier 1][F14] HR Solutions enquiry and consultation booking endpoints create valid advisory records', async () => {
    const client = createApiClient();
    const pkgRes = await client.get('/api/v1/hr-solutions/packages');
    expect(pkgRes.status).toBe(200);

    const packages = extractList(pkgRes.data, ['packages', 'items', 'data']);
    expect(packages.length).toBeGreaterThan(0);
    const activePkg =
      packages.find((p) => p['isActive'] !== false) ?? packages[0]!;
    const packageId = String(activePkg['id']);

    const enqId = uniqueId('hr-enq');
    const enqEmail = uniqueEmail('hr');
    const enqRes = await client.post('/api/v1/hr-solutions/enquiries', {
      packageId,
      fullName: `Folake Balogun (${enqId})`,
      email: enqEmail,
      phone: uniquePhone(),
      organisation: `Mainland Logistics SME (${enqId})`,
      message: 'Need Nigerian Labour Act and NDPA-aligned employee handbook and onboarding policies.',
    });
    expect([200, 201]).toContain(enqRes.status);

    const enquiry = unwrapSubmission(enqRes.data, ['enquiry', 'submission', 'data']);
    expect(typeof enquiry['id']).toBe('string');
    expect((enquiry['id'] as string).length).toBeGreaterThan(0);
    expect(enquiry['email']).toBe(enqEmail);
    expect(typeof enquiry['status']).toBe('string');

    const bookId = uniqueId('hr-book');
    const bookEmail = uniqueEmail('hr-book');
    const bookRes = await client.post('/api/v1/hr-solutions/bookings', {
      packageId,
      fullName: `Damilola Ogunleye (${bookId})`,
      email: bookEmail,
      phone: uniquePhone(),
      organisation: `West Coast Manufacturing Plc (${bookId})`,
      preferredDate: '2026-12-18',
      participantCount: 250,
      deliveryMode: 'CORPORATE_ONSITE',
      notes: `Enterprise workforce planning and performance management advisory (${bookId})`,
    });
    expect([200, 201]).toContain(bookRes.status);

    const booking = unwrapSubmission(bookRes.data, ['booking', 'submission', 'data']);
    expect(typeof booking['id']).toBe('string');
    expect((booking['id'] as string).length).toBeGreaterThan(0);
    expect(booking['email']).toBe(bookEmail);
    expect(booking['participantCount']).toBe(250);
    expect(typeof booking['status']).toBe('string');
  });

  it('[Tier 1][F14] Partnerships tiers, enquiry, and discovery booking endpoints operate end-to-end', async () => {
    const client = createApiClient();
    const tiersRes = await client.get('/api/v1/partnerships/tiers');
    expect(tiersRes.status).toBe(200);

    const tiers = extractList(tiersRes.data, ['tiers', 'items', 'data']);
    expect(tiers.length).toBeGreaterThan(0);
    for (const tier of tiers) {
      expect(typeof tier['id']).toBe('string');
      expect(typeof tier['slug']).toBe('string');
      expect(typeof tier['title']).toBe('string');
      expect(typeof tier['partnerType']).toBe('string');
      expect(Array.isArray(tier['benefits'])).toBe(true);
      expect((tier['benefits'] as unknown[]).length).toBeGreaterThan(0);
    }

    const activeTier = tiers.find((t) => t['isActive'] !== false) ?? tiers[0]!;
    const tierId = String(activeTier['id']);

    const enqId = uniqueId('part-enq');
    const enqEmail = uniqueEmail('partner');
    const enqRes = await client.post('/api/v1/partnerships/enquiries', {
      tierId,
      fullName: `Emeka Onyeama (${enqId})`,
      email: enqEmail,
      phone: uniquePhone(),
      organisation: `Nigerian University Career Centre (${enqId})`,
      message: 'Exploring graduate employability and campus talent partnership with BVODAC Ltd.',
    });
    expect([200, 201]).toContain(enqRes.status);

    const enquiry = unwrapSubmission(enqRes.data, ['enquiry', 'submission', 'data']);
    expect(typeof enquiry['id']).toBe('string');
    expect(enquiry['email']).toBe(enqEmail);
    expect(typeof enquiry['status']).toBe('string');

    const bookId = uniqueId('part-book');
    const bookEmail = uniqueEmail('partner-book');
    const bookRes = await client.post('/api/v1/partnerships/bookings', {
      tierId,
      fullName: `Sadiq Abdullahi (${bookId})`,
      email: bookEmail,
      phone: uniquePhone(),
      organisation: `Northern SME Chamber (${bookId})`,
      preferredDate: '2026-12-20',
      participantCount: 4,
      deliveryMode: 'VIRTUAL_LIVE',
      notes: `Strategic partnership discovery call (${bookId})`,
    });
    expect([200, 201]).toContain(bookRes.status);

    const booking = unwrapSubmission(bookRes.data, ['booking', 'submission', 'data']);
    expect(typeof booking['id']).toBe('string');
    expect(booking['email']).toBe(bookEmail);
    expect(typeof booking['status']).toBe('string');
  });

  it('[Tier 1][F14] Future-activation catalogs and enquiry/booking endpoints work for unauthenticated visitors and authenticated users without self-serve billing lockouts', async () => {
    const anonClient = createApiClient();
    const anonCatalog = await anonClient.get('/api/v1/academy/programs');
    expect(anonCatalog.status).toBe(200);
    const anonEnq = await anonClient.post('/api/v1/academy/enquiries', {
      fullName: 'Visitor Amina',
      email: uniqueEmail('visitor-acad'),
      phone: uniquePhone(),
      organisation: 'Abuja Tech Hub',
      message: 'Requesting upcoming Academy cohort dates and corporate pricing.',
    });
    expect([200, 201]).toContain(anonEnq.status);

    const authClient = createApiClient();
    const candReg = buildCandidateRegistration();
    const regRes = await authClient.post<{ accessToken: string; user: { id: string } }>(
      '/api/v1/auth/register',
      candReg,
    );
    expect([200, 201]).toContain(regRes.status);
    authClient.setToken(regRes.data.accessToken);

    const hrPkgs = await authClient.get('/api/v1/hr-solutions/packages');
    expect(hrPkgs.status).toBe(200);
    const packages = extractList(hrPkgs.data, ['packages', 'items', 'data']);
    expect(packages.length).toBeGreaterThan(0);

    const hrBook = await authClient.post('/api/v1/hr-solutions/bookings', {
      packageId: String(packages[0]!['id']),
      fullName: candReg.fullName,
      email: candReg.email,
      phone: candReg.phone,
      organisation: 'ZoboPay SME Team',
      preferredDate: '2026-12-22',
      participantCount: 20,
      notes: 'Authenticated booking without self-serve billing gate.',
    });
    expect([200, 201]).toContain(hrBook.status);

    const partnerTiers = await authClient.get('/api/v1/partnerships/tiers');
    expect(partnerTiers.status).toBe(200);
    const tiers = extractList(partnerTiers.data, ['tiers', 'items', 'data']);
    expect(tiers.length).toBeGreaterThan(0);

    const partnerBook = await authClient.post('/api/v1/partnerships/bookings', {
      tierId: String(tiers[0]!['id']),
      fullName: candReg.fullName,
      email: candReg.email,
      phone: candReg.phone,
      organisation: 'Lagos Developers Collective',
      preferredDate: '2026-12-23',
      participantCount: 3,
      notes: 'Authenticated partnership discovery booking.',
    });
    expect([200, 201]).toContain(partnerBook.status);
  });

  // =========================================================================
  // Tier 2 — Boundary, Validation, Framing & Security Tests (6 tests)
  // =========================================================================

  it('[Tier 2][F14] Academy enquiry and booking reject empty bodies, malformed email, short fields, and invalid UUID programId', async () => {
    const client = createApiClient();

    const emptyEnq = await client.post('/api/v1/academy/enquiries', {});
    expect([400, 422]).toContain(emptyEnq.status);

    const badEmailEnq = await client.post('/api/v1/academy/enquiries', {
      fullName: 'Adaeze Nwosu',
      email: 'not-an-email',
      message: 'Valid enquiry message for Academy cohort.',
    });
    expect([400, 422]).toContain(badEmailEnq.status);

    const shortMsgEnq = await client.post('/api/v1/academy/enquiries', {
      fullName: 'A',
      email: uniqueEmail('short'),
      message: 'hi',
    });
    expect([400, 422]).toContain(shortMsgEnq.status);

    const badUuidBook = await client.post('/api/v1/academy/bookings', {
      programId: 'not-a-valid-uuid',
      fullName: 'Adaeze Nwosu',
      email: uniqueEmail('bad-uuid'),
      participantCount: 5,
    });
    expect([400, 422]).toContain(badUuidBook.status);
  });

  it('[Tier 2][F14] Academy booking rejects zero, negative, and over-limit participantCount and unknown programId', async () => {
    const client = createApiClient();

    const zeroRes = await client.post('/api/v1/academy/bookings', {
      fullName: 'Chidi Okafor',
      email: uniqueEmail('zero-part'),
      participantCount: 0,
      preferredDate: '2026-12-15',
    });
    expect([400, 422]).toContain(zeroRes.status);

    const negRes = await client.post('/api/v1/academy/bookings', {
      fullName: 'Chidi Okafor',
      email: uniqueEmail('neg-part'),
      participantCount: -5,
      preferredDate: '2026-12-15',
    });
    expect([400, 422]).toContain(negRes.status);

    const overLimitRes = await client.post('/api/v1/academy/bookings', {
      fullName: 'Chidi Okafor',
      email: uniqueEmail('over-part'),
      participantCount: 50_000,
      preferredDate: '2026-12-15',
    });
    expect([400, 422]).toContain(overLimitRes.status);

    const unknownProgramRes = await client.post('/api/v1/academy/bookings', {
      programId: '00000000-0000-4000-8000-000000000999',
      fullName: 'Chidi Okafor',
      email: uniqueEmail('unknown-prog'),
      participantCount: 5,
      preferredDate: '2026-12-15',
    });
    expect([400, 404, 422]).toContain(unknownProgramRes.status);
  });

  it('[Tier 2][F14] HR Solutions enquiry and booking reject zero/negative participantCount, blank fullName, invalid email, and invalid packageId', async () => {
    const client = createApiClient();

    const blankNameRes = await client.post('/api/v1/hr-solutions/enquiries', {
      fullName: '',
      email: uniqueEmail('blank-hr'),
      message: 'Valid HR Solutions enquiry body text.',
    });
    expect([400, 422]).toContain(blankNameRes.status);

    const badEmailRes = await client.post('/api/v1/hr-solutions/enquiries', {
      fullName: 'Folake Balogun',
      email: 'bad@',
      message: 'Valid HR Solutions enquiry body text.',
    });
    expect([400, 422]).toContain(badEmailRes.status);

    const zeroHeadcountRes = await client.post('/api/v1/hr-solutions/bookings', {
      fullName: 'Damilola Ogunleye',
      email: uniqueEmail('zero-hr'),
      participantCount: 0,
      preferredDate: '2026-12-18',
    });
    expect([400, 422]).toContain(zeroHeadcountRes.status);

    const negHeadcountRes = await client.post('/api/v1/hr-solutions/bookings', {
      fullName: 'Damilola Ogunleye',
      email: uniqueEmail('neg-hr'),
      participantCount: -10,
      preferredDate: '2026-12-18',
    });
    expect([400, 422]).toContain(negHeadcountRes.status);

    const badPkgRes = await client.post('/api/v1/hr-solutions/bookings', {
      packageId: 'unknown-hr-pkg-xyz',
      fullName: 'Damilola Ogunleye',
      email: uniqueEmail('bad-pkg'),
      participantCount: 25,
    });
    expect([400, 422]).toContain(badPkgRes.status);

    const unknownPkgRes = await client.post('/api/v1/hr-solutions/bookings', {
      packageId: '00000000-0000-4000-8000-000000000999',
      fullName: 'Damilola Ogunleye',
      email: uniqueEmail('unknown-pkg'),
      participantCount: 25,
    });
    expect([400, 404, 422]).toContain(unknownPkgRes.status);
  });

  it('[Tier 2][F14] Partnerships enquiry and booking reject invalid tierId, missing contact fields, and oversized message or notes payloads', async () => {
    const client = createApiClient();

    const missingFieldsRes = await client.post('/api/v1/partnerships/enquiries', {
      organisation: 'Lagos Chamber of Commerce',
    });
    expect([400, 422]).toContain(missingFieldsRes.status);

    const invalidTierUuidRes = await client.post('/api/v1/partnerships/bookings', {
      tierId: 'unknown-tier-xyz',
      fullName: 'Emeka Onyeama',
      email: uniqueEmail('bad-tier'),
    });
    expect([400, 422]).toContain(invalidTierUuidRes.status);

    const unknownTierRes = await client.post('/api/v1/partnerships/bookings', {
      tierId: '00000000-0000-4000-8000-000000000999',
      fullName: 'Emeka Onyeama',
      email: uniqueEmail('unknown-tier'),
    });
    expect([400, 404, 422]).toContain(unknownTierRes.status);

    const oversizedEnqRes = await client.post('/api/v1/partnerships/enquiries', {
      fullName: 'Emeka Onyeama',
      email: uniqueEmail('huge-part'),
      organisation: 'Northern SME Chamber',
      message: 'A'.repeat(10_000),
    });
    expect([400, 413, 422]).toContain(oversizedEnqRes.status);

    const oversizedBookRes = await client.post('/api/v1/partnerships/bookings', {
      fullName: 'Sadiq Abdullahi',
      email: uniqueEmail('huge-part-book'),
      notes: 'B'.repeat(10_000),
    });
    expect([400, 413, 422]).toContain(oversizedBookRes.status);
  });

  it('[Tier 2][F14] Academy catalog strictly uses participation/completion framing without unaccredited degree claims', async () => {
    const client = createApiClient();
    const res = await client.get('/api/v1/academy/programs');
    expect(res.status).toBe(200);

    const programs = extractList(res.data, ['programs', 'items', 'data']);
    expect(programs.length).toBeGreaterThan(0);

    for (const program of programs) {
      expect(String(program['certificateType'])).toMatch(
        /certificate of (participation|completion)/i,
      );
      expect(String(program['accreditationNote'])).toMatch(
        /authorized|accreditation|partner/i,
      );
    }

    const serialized = JSON.stringify(programs);
    expect(serialized).not.toMatch(
      /\b(bachelor('s)?\s+degree|master('s)?\s+degree|phd|doctorate|nuc\s+accredited)\b/i,
    );
  });

  it('[Tier 2][F14] Future-activation endpoints neutralize malformed JSON and script payloads without leaking stack traces', async () => {
    const client = createApiClient();

    const malformedRes = await client.postRawBuffer(
      '/api/v1/academy/enquiries',
      '{bad json',
      { 'content-type': 'application/json' },
    );
    expect([400, 422]).toContain(malformedRes.status);
    expect(malformedRes.rawText).not.toMatch(/at\s+\w+\s+\(|node_modules|pg_/i);

    const xssPayload = '<script>alert("xss")</script>';
    const targets = [
      '/api/v1/academy/enquiries',
      '/api/v1/hr-solutions/enquiries',
      '/api/v1/partnerships/enquiries',
    ];

    for (const endpoint of targets) {
      const res = await client.post(endpoint, {
        fullName: 'Security Test User',
        email: uniqueEmail('xss-future'),
        organisation: `Org ${xssPayload}`,
        message: `Checking script neutralization ${xssPayload}`,
      });
      expect([200, 201, 400, 422]).toContain(res.status);
      const contentType = res.headers.get('content-type') || '';
      expect(contentType).not.toContain('text/html');
      expect(res.rawText).not.toMatch(/at\s+\w+\s+\(|node_modules|pg_/i);
    }
  });
});
