import { resolveApiBaseUrl } from '@offroad/shared';

const API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${endpoint}`, { ...options, headers });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new Error('اتصال با سرور برقرار نشد.');
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: 'خطا در ارتباط با سرور' }));
    const message = Array.isArray(error.message)
      ? error.message[0]
      : error.message || `HTTP ${res.status}`;
    throw new Error(message);
  }

  return res.json();
}

export type ProductChatMessage = {
  id: string;
  body: string;
  senderId: string;
  senderName: string;
  isMine: boolean;
  readAt: string | null;
  createdAt: string;
};

export type ProductConversationSummary = {
  id: string;
  productId: string;
  buyerId: string;
  sellerId: string;
  role: 'buyer' | 'seller';
  lastMessageAt: string;
  createdAt: string;
  unreadCount: number;
  otherParty: { id: string; name: string };
  product: {
    id: string;
    title: string;
    price: number;
    status: string;
    image: string | null;
  };
  lastMessage: {
    id: string;
    body: string;
    senderId: string;
    isMine: boolean;
    readAt: string | null;
    createdAt: string;
  } | null;
};

export type ProductConversationDetail = ProductConversationSummary & {
  messages: ProductChatMessage[];
};

export const api = {
  auth: {
    register: (data: {
      phone: string;
      email: string;
      name: string;
      password: string;
      city?: string;
      referralCode?: string;
    }) =>
      request<{
        requiresVerification: boolean;
        email: string;
        maskedEmail: string;
        message: string;
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    verifyEmail: (data: { email: string; code: string }) =>
      request<{ token: string; user: any }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    resendVerification: (data: { email: string }) =>
      request<{ message: string; maskedEmail?: string }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    login: (data: { identifier: string; password: string }) =>
      request<{ token: string; user: any }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    requestLoginCode: (data: { email: string }) =>
      request<{ message: string; maskedEmail: string }>('/auth/login/request-code', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    verifyLoginCode: (data: { email: string; code: string }) =>
      request<{ token: string; user: any }>('/auth/login/verify-code', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    forgotPassword: (data: { email: string }) =>
      request<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    profile: () => request<any>('/auth/profile'),
  },

  products: {
    list: (params?: Record<string, string>, init?: { signal?: AbortSignal }) => {
      const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
      return request<{
        products: any[];
        total: number;
        page: number;
        totalPages: number;
      }>(`/products${qs}`, { signal: init?.signal });
    },
    get: (id: string, init?: { signal?: AbortSignal }) =>
      request<any>(`/products/${id}`, { signal: init?.signal }),
    related: (id: string, batch?: 1 | 2, init?: { signal?: AbortSignal }) =>
      request<{ products: any[]; hasMore?: boolean }>(
        `/products/${id}/related${batch ? `?batch=${batch}` : ''}`,
        {
          signal: init?.signal,
        },
      ),
    listingQuota: () =>
      request<{
        activeCount: number;
        freeLimit: number | null;
        defaultLimit: number;
        hasCustomLimit: boolean;
        remainingFree: number | null;
        requiresListingFee: boolean;
        listingFee: number;
        paymentGraceDays: number;
        activeNewCount: number;
        newLimit: number | null;
        defaultNewLimit: number;
        hasCustomNewLimit: boolean;
        remainingNew: number | null;
        atNewLimit: boolean;
        unlimitedListings?: boolean;
      }>('/products/listing-quota'),
    create: (data: any) =>
      request<any>('/products', { method: 'POST', body: JSON.stringify(data) }),
    createPublic: (data: any) =>
      request<{
        product: any;
        requiresListingFee: boolean;
        requiresAdminApproval?: boolean;
        activeCount?: number;
        freeLimit?: number;
        listingFee: number;
        paymentDueAt: string | null;
      }>('/products/public', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) =>
      request<any>(`/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    delete: (id: string) => request<any>(`/products/${id}`, { method: 'DELETE' }),
    payListingFee: (id: string) =>
      request<any>(`/products/${id}/pay-listing-fee`, { method: 'POST' }),
    reactivate: (id: string) =>
      request<{
        product: any;
        requiresListingFee: boolean;
        activeCount?: number;
        freeLimit?: number;
        listingFee: number;
        paymentDueAt: string | null;
      }>(`/products/${id}/reactivate`, { method: 'POST' }),
    applyStrengthened: (id: string) =>
      request<any>(`/products/${id}/apply-strengthened`, { method: 'POST' }),
    applyBoost: (id: string) => request<any>(`/products/${id}/apply-boost`, { method: 'POST' }),
    applyBoostCredit: (id: string) =>
      request<any>(`/products/${id}/apply-boost-credit`, { method: 'POST' }),
    report: (id: string, data: { title: string; description: string }) =>
      request<{ message: string }>(`/products/${id}/report`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  categories: {
    list: () =>
      request<{
        parts: Array<{
          id: string;
          name: string;
          slug: string;
          parentId?: string | null;
        }>;
        carBrands: Array<{ value: string; label: string }>;
        libraries: Array<{
          id: string;
          name: string;
          slug: string;
          kind: 'PART' | 'CAR_BRAND';
          children: Array<{
            id: string;
            name: string;
            slug: string;
            kind: 'PART' | 'CAR_BRAND';
            children: unknown[];
          }>;
        }>;
      }>('/categories'),
    seed: () => request<any>('/categories/seed', { method: 'POST' }),
  },

  orders: {
    my: () => request<any[]>('/orders/my'),
    selling: () => request<any[]>('/orders/selling'),
    sellerConfirm: (orderId: string, itemId: string) =>
      request<any>(`/orders/${orderId}/items/${itemId}/seller-confirm`, {
        method: 'POST',
      }),
    submitPackaging: (
      orderId: string,
      itemId: string,
      data: { video: string; videoDurationSeconds: number; images: string[] },
    ) =>
      request<any>(`/orders/${orderId}/items/${itemId}/packaging`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    markShipped: (orderId: string, itemId: string, receipt: string) =>
      request<any>(`/orders/${orderId}/items/${itemId}/shipped`, {
        method: 'POST',
        body: JSON.stringify({ receipt }),
      }),
    buyerCancel: (orderId: string, itemId: string) =>
      request<any>(`/orders/${orderId}/items/${itemId}/buyer-cancel`, {
        method: 'POST',
      }),
    buyerConfirm: (orderId: string, itemId: string) =>
      request<any>(`/orders/${orderId}/items/${itemId}/buyer-confirm`, {
        method: 'POST',
      }),
    buyerReport: (orderId: string, itemId: string) =>
      request<{ supportUrl: string }>(`/orders/${orderId}/items/${itemId}/buyer-report`, {
        method: 'POST',
      }),
    preview: (data: { items: { productId: string; quantity: number; color?: string }[] }) =>
      request<{
        items: Array<{
          productId: string;
          title: string;
          image: string | null;
          quantity: number;
          unitPrice: number;
          lineTotal: number;
          color?: string | null;
          colorLabel?: string | null;
        }>;
        subtotal: number;
        total: number;
        itemCount: number;
      }>('/orders/preview', { method: 'POST', body: JSON.stringify(data) }),
    create: (data: {
      items: { productId: string; quantity: number; color?: string }[];
      address: string;
      phone?: string;
      note?: string;
      paymentMethod: 'ONLINE';
    }) =>
      request<{ id: string; paymentUrl: string; localTest?: boolean }>('/orders', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    get: (id: string) => request<any>(`/orders/${id}`),
  },

  productChats: {
    list: () => request<ProductConversationSummary[]>('/product-chats'),
    unreadCount: () => request<{ count: number }>('/product-chats/unread-count'),
    start: (productId: string) => {
      const id = productId?.trim();
      if (!id) {
        return Promise.reject(new Error('شناسه آگهی نامعتبر است'));
      }
      return request<ProductConversationSummary>('/product-chats', {
        method: 'POST',
        body: JSON.stringify({ productId: id }),
      });
    },
    get: (id: string) => request<ProductConversationDetail>(`/product-chats/${id}`),
    send: (id: string, body: string) =>
      request<ProductChatMessage>(`/product-chats/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    markRead: (id: string) =>
      request<{ updated: number }>(`/product-chats/${id}/read`, {
        method: 'PATCH',
      }),
  },

  payments: {
    prepare: (data: { productId: string; purpose: string; nextPurpose?: string }) =>
      request<{
        product: {
          id: string;
          title: string;
          price: number;
          image: string | null;
          status: string;
          listingPaymentDueAt: string | null;
        };
        purpose: string;
        purposeLabel: string;
        amount: number;
        nextPurpose: string | null;
        gateways: Array<{ id: string; label: string; enabled: boolean }>;
      }>('/payments/prepare', { method: 'POST', body: JSON.stringify(data) }),
    initiate: (data: {
      productId: string;
      purpose: string;
      gateway: string;
      nextPurpose?: string;
    }) =>
      request<{
        paymentSessionId: string;
        paymentUrl: string;
        trackId: string;
        amount: number;
        purpose: string;
        productId: string;
        localTest?: boolean;
        requiresAdminApproval?: boolean;
      }>('/payments/initiate', { method: 'POST', body: JSON.stringify(data) }),
    getSession: (id: string) =>
      request<{
        id: string;
        status: string;
        purpose: string;
        purposeLabel: string;
        gateway: string;
        amount: number;
        nextPurpose: string | null;
        paidAt: string | null;
        product: {
          id: string;
          title: string;
          price: number;
          image: string | null;
          status: string;
        };
      }>(`/payments/sessions/${id}`),
  },

  users: {
    profile: () => request<any>('/users/profile'),
    /** Legacy: every ad at once. Prefer `productsPage`. */
    products: () => request<any[]>('/users/products?all=true'),
    /** One page of the signed-in user's ads. */
    productsPage: (
      params: { page?: number; limit?: number; scope?: 'ALL' | 'ACTIVE' | 'PENDING' | 'ARCHIVED' },
      init?: { signal?: AbortSignal },
    ) => {
      const query = new URLSearchParams();
      if (params.page) query.set('page', String(params.page));
      if (params.limit) query.set('limit', String(params.limit));
      if (params.scope) query.set('scope', params.scope);
      const qs = query.toString();
      return request<{
        products: any[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>(`/users/products${qs ? `?${qs}` : ''}`, { signal: init?.signal });
    },
    seller: (id: string) => request<any>(`/users/sellers/${id}`),
    /** One page of a seller's public (ACTIVE) ads. */
    sellerProductsPage: (
      id: string,
      params: { page?: number; limit?: number },
      init?: { signal?: AbortSignal },
    ) => {
      const query = new URLSearchParams();
      if (params.page) query.set('page', String(params.page));
      if (params.limit) query.set('limit', String(params.limit));
      const qs = query.toString();
      return request<{
        products: any[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>(`/users/sellers/${id}/products${qs ? `?${qs}` : ''}`, { signal: init?.signal });
    },
    updateProfile: (data: any) =>
      request<any>('/users/profile', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    changePassword: (data: { currentPassword: string; newPassword: string }) =>
      request<{ message: string }>('/users/profile/password', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    messages: () => request<any[]>('/users/messages'),
    messagesUnreadCount: () => request<{ count: number }>('/users/messages/unread-count'),
    markMessageRead: (id: string) =>
      request<any>(`/users/messages/${id}/read`, { method: 'PATCH' }),
    markAllMessagesRead: () =>
      request<{ updated: number }>('/users/messages/read-all', {
        method: 'PATCH',
      }),
    favoriteIds: () => request<{ productIds: string[] }>('/users/favorites/ids'),
    favorites: () => request<any[]>('/users/favorites'),
    addFavorite: (productId: string) =>
      request<{ productId: string; favorited: boolean }>(`/users/favorites/${productId}`, {
        method: 'POST',
      }),
    removeFavorite: (productId: string) =>
      request<{ productId: string; favorited: boolean }>(`/users/favorites/${productId}`, {
        method: 'DELETE',
      }),
    pushConfig: () => request<{ enabled: boolean; publicKey: string | null }>('/users/push/config'),
    pushSubscribe: (data: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
      request<{ subscribed: boolean }>('/users/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    pushUnsubscribe: (data: { endpoint: string }) =>
      request<{ unsubscribed: boolean }>('/users/push/subscribe', {
        method: 'DELETE',
        body: JSON.stringify(data),
      }),
  },

  auctions: {
    summary: (productId: string) => request<any>(`/auctions/${productId}/summary`),
    placeBid: (
      productId: string,
      data: {
        amount: number;
        bidderName: string;
        bidderPhone: string;
        bidderAddress: string;
        bidderCity?: string;
      },
    ) =>
      request<any>(`/auctions/${productId}/bids`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },
};
