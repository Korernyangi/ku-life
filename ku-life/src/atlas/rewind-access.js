const statuses = ['free', 'purchase_required', 'unlimited'];
const demoKey = 'ku-life:rewind-preview:access';
const accessErrors = {
  REWIND_SESSION_INVALID: '로그인 세션을 확인하지 못했어요. 시작 화면에서 다시 로그인해 주세요.',
  REWIND_SCHOOL_EMAIL_REQUIRED: '이메일을 인증한 고려대 계정(@korea.ac.kr)으로 로그인해 주세요.',
  REWIND_NICKNAME_REQUIRED: '시작 화면의 내 계정에서 닉네임을 1~20자로 저장해 주세요.',
  REWIND_CONFIGURATION_MISSING: '운영 서버의 Supabase 연결 설정이 빠져 있어요.',
  REWIND_SCHEMA_MISSING: '운영 데이터베이스에 치팅모드 설정이 빠져 있어요. (Supabase rewind.sql)',
  REWIND_DATABASE_PERMISSION: '운영 서버에서 치팅모드 데이터베이스에 접근할 권한이 없어요.',
  CHECKOUT_UNAVAILABLE: '그로블 결제를 준비 중이에요.',
};

export function readRewindStorage(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function createRewindAccess(getToken, mockStorage = null) {
  async function request(path, body, acceptedError) {
    const token = await getToken();
    if (!token) throw new Error('로그인한 계정으로 이용권을 확인해 주세요.');
    const response = await fetch('/api/rewind-' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (!response.ok && response.status !== acceptedError) {
      const result = await response.json().catch(() => null);
      if (Object.hasOwn(accessErrors, result?.error)) throw new Error(accessErrors[result.error]);
      if (response.status === 404) throw new Error('운영 배포에서 치팅모드 API를 찾을 수 없어요.');
      throw new Error('치팅모드 서버에 연결하지 못했어요. 다시 시도해 주세요.');
    }
    return response.json();
  }

  if (mockStorage) {
    const read = () => readRewindStorage(mockStorage, demoKey) ?? { status: 'free', starts: {} };
    const write = value => mockStorage.setItem(demoKey, JSON.stringify(value));
    return {
      access: async () => read().status,
      start: async ({ requestId }) => {
        const demo = read();
        if (Object.hasOwn(demo.starts, requestId)) return { branchId: demo.starts[requestId] };
        if (demo.status === 'purchase_required') return { branchId: null };
        const branchId = requestId;
        demo.starts[requestId] = branchId;
        if (demo.status === 'free') demo.status = 'purchase_required';
        write(demo);
        return { branchId };
      },
      checkout: async () => ({ checkoutUrl: '?rewind=preview-checkout' }),
      completePurchase() {
        write({ ...read(), status: 'unlimited' });
      },
      reset() {
        mockStorage.removeItem(demoKey);
      },
    };
  }

  return {
    async access() {
      const { status } = await request('access');
      if (!statuses.includes(status)) throw new Error('이용권 상태를 확인하지 못했어요. 다시 시도해 주세요.');
      return status;
    },
    async start(selection) {
      const { branchId, status } = await request('start', selection);
      if (status === 'purchase_required' && !branchId) return { branchId: null };
      if (typeof branchId !== 'string' || !branchId) throw new Error('분기 시작을 확인하지 못했어요.');
      return { branchId };
    },
    async checkout() {
      const { checkoutUrl, status } = await request('checkout', {}, 409);
      if (!checkoutUrl && (status === 'free' || status === 'unlimited')) return { status };
      const url = new URL(checkoutUrl);
      if (url.protocol !== 'https:' || !(url.hostname === 'groble.im' || url.hostname.endsWith('.groble.im'))) {
        throw new Error('그로블 결제 주소를 확인하지 못했어요.');
      }
      return { checkoutUrl: url.href };
    },
  };
}
