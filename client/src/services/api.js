const resolveApiOrigin = () => {
  const envUrl = (import.meta.env.VITE_API_BASE_URL || '').trim();

  // If running in browser on a production/remote domain (e.g. mwseagle.com)
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.');
    if (!isLocal) {
      // If envUrl is a remote URL, use it; otherwise always default to the live backend
      if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
        return envUrl;
      }
      return 'https://api.mwseagle.com';
    }
  }

  // Running locally
  if (envUrl) {
    return envUrl;
  }
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    if (host.startsWith('192.168.') || host.startsWith('10.')) {
      return `http://${host}:5001`;
    }
  }
  return 'http://localhost:5001';
};

export const API_ORIGIN = resolveApiOrigin().replace(/\/+$/, '');
export const API_BASE_URL = `${API_ORIGIN}/api`;

/**
 * Helper to build media URLs pointing to either cloud backend or local server
 */
export const getMediaUrl = (url) => {
  if (!url) return '';
  const normalized = String(url).trim().replace(/\\/g, '/');

  // Route any AWS S3 URLs through backend proxy so private S3 assets stream reliably with 200 OK without 403 or 301 errors
  if (normalized.includes('amazonaws.com')) {
    const keyMatch = normalized.match(/amazonaws\.com\/(.+)$/);
    if (keyMatch && keyMatch[1]) {
      return `${API_ORIGIN}/api/s3/${keyMatch[1]}`;
    }
    const match = normalized.match(/(products|categories|advertisements|stickers|payments|profiles|profile-images)\/([^/?#]+)/);
    if (match) {
      return `${API_ORIGIN}/api/s3/${match[1]}/${match[2]}`;
    }
  }

  // Route /uploads/... through backend proxy
  if (normalized.startsWith('/uploads/') || normalized.startsWith('uploads/')) {
    const match = normalized.match(/uploads\/(products|categories|advertisements|stickers|payments|profiles|profile-images)\/([^/?#]+)/);
    if (match) {
      return `${API_ORIGIN}/api/s3/${match[1]}/${match[2]}`;
    }
    const cleanPath = normalized.startsWith('/') ? normalized : `/${normalized}`;
    return `${API_ORIGIN}${cleanPath}`;
  }

  // Blob and data URLs
  if (normalized.startsWith('blob:') || normalized.startsWith('data:')) {
    return normalized;
  }

  // External web URLs
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) {
    return normalized;
  }

  // Public static assets served from client public directory
  if (
    normalized.startsWith('/cat_') || normalized.startsWith('/mws_') || normalized.startsWith('/goa_') || normalized.startsWith('/favicon') ||
    normalized.startsWith('cat_') || normalized.startsWith('mws_') || normalized.startsWith('goa_')
  ) {
    return normalized.startsWith('/') ? normalized : `/${normalized}`;
  }
  const cleanPath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `${API_ORIGIN}${cleanPath}`;
};

/**
 * Category-specific fallback image resolver.
 * Ensures that if a product's media file is unreachable, it never falls back
 * to a generic external stock photo that makes different products look identical.
 */
export const getProductFallbackImage = (category) => {
  if (!category) return '/cat_charger.jpg';
  const c = String(category).toLowerCase().replace(/[\s_-]+/g, '');
  if (c.includes('neckband') || c.includes('neck')) return '/cat_neckband.jpg';
  if (c.includes('cable') || c.includes('wire')) return '/cat_data_cable.jpg';
  if (c.includes('earbud') || c.includes('tws') || c.includes('airbud') || c.includes('bud')) return '/cat_earbud.jpg';
  if (c.includes('earphone') || c.includes('headphone') || c.includes('audio')) return '/cat_earphone.jpg';
  if (c.includes('dccharger') || c.includes('carcharger') || c.includes('dc')) return '/cat_dc_charger.jpg';
  if (c.includes('charger')) return '/cat_charger.jpg';
  if (c.includes('powerbank') || c.includes('battery') || c.includes('power')) return '/cat_power_bank.jpg';
  if (c.includes('speaker') || c.includes('bt')) return '/cat_bt_speaker.jpg';
  if (c.includes('otg')) return '/cat_otg.jpg';
  return '/cat_charger.jpg';
};

export const getCategoryFallbackImage = getProductFallbackImage;

/**
 * Universal Fetch wrapper with JWT injection & error handling
 */
const request = async (endpoint, options = {}) => {
  const token = localStorage.getItem('mobile_parts_token');
  const isFormData = options.body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers
  };

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      credentials: 'include',
      headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(data.message || `Request failed with status ${response.status}`);
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  } catch (error) {
    throw error;
  }
};

export const api = {
  // Authentication Endpoints
  auth: {
    login: (credentials) =>
      request('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials)
      }),

    loginWithGoogle: (payload) =>
      request('/auth/google', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    refreshSession: (refreshToken) =>
      request('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ refreshToken })
      }),

    logout: (refreshToken) =>
      request('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken })
      }),

    registerCustomer: (payload) =>
      request('/auth/register/customer', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    registerDistributor: (payload) =>
      request('/auth/register/distributor', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    registerRetailer: (payload) =>
      request('/auth/register/retailer', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    getMe: () =>
      request('/auth/me', {
        method: 'GET'
      }),

    uploadProfilePhoto: (formData) =>
      request('/auth/profile/photo', {
        method: 'POST',
        body: formData
      }),

    uploadRegistrationPhoto: (formData) =>
      request('/auth/profile/upload-unregistered', {
        method: 'POST',
        body: formData
      }),

    getProfilePhotoUrl: () =>
      request('/auth/profile/photo-url', {
        method: 'GET'
      })
  },

  // Admin Management Endpoints
  admin: {
    getUserPhotoHistory: (id) =>
      request(`/admin/users/${id}/photo-history`, {
        method: 'GET'
      }),
    getMetrics: () =>
      request('/admin/metrics', {
        method: 'GET'
      }),

    getUsers: ({ userType = 'All', accountStatus = 'All', search = '' } = {}) => {
      const params = new URLSearchParams();
      if (userType && userType !== 'All') params.append('userType', userType);
      if (accountStatus && accountStatus !== 'All') params.append('accountStatus', accountStatus);
      if (search) params.append('search', search);

      return request(`/admin/users?${params.toString()}`, {
        method: 'GET'
      });
    },

    getUserById: (id) =>
      request(`/admin/users/${id}`, {
        method: 'GET'
      }),

    approveUser: (id) =>
      request(`/admin/users/${id}/approve`, {
        method: 'PATCH'
      }),

    rejectUser: (id, reason) =>
      request(`/admin/users/${id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ reason })
      }),

    approveDistributor: (id) =>
      request(`/admin/distributors/${id}/approve`, {
        method: 'PATCH'
      }),

    rejectDistributor: (id, reason) =>
      request(`/admin/distributors/${id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ reason })
      }),

    suspendUser: (id, reason) =>
      request(`/admin/users/${id}/suspend`, {
        method: 'PATCH',
        body: JSON.stringify({ reason })
      }),

    activateUser: (id) =>
      request(`/admin/users/${id}/activate`, {
        method: 'PATCH'
      }),

    updateUser: (id, data) =>
      request(`/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      }),

    resetUserPassword: (id, newPassword) =>
      request(`/admin/users/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword })
      }),

    getUserHistory: (id) =>
      request(`/admin/users/${id}/history`, {
        method: 'GET'
      }),

    uploadUserPhoto: (id, formData) =>
      request(`/admin/users/${id}/photo`, {
        method: 'POST',
        body: formData
      }),

    getUserAudits: (id) =>
      request(`/admin/users/${id}/audits`, {
        method: 'GET'
      }),

    deleteUser: (id) =>
      request(`/admin/users/${id}`, {
        method: 'DELETE'
      })
  },

  // Advertisements System (Images and Videos for Landing Board)
  advertisements: {
    getActive: () =>
      request('/advertisements', {
        method: 'GET'
      }),

    getAll: () =>
      request('/advertisements/all', {
        method: 'GET'
      }),

    uploadMedia: (formData) =>
      request('/advertisements/upload', {
        method: 'POST',
        body: formData
      }),

    create: (payload) =>
      request('/advertisements', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    update: (id, payload) =>
      request(`/advertisements/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      }),

    setDefault: (id) =>
      request(`/advertisements/${id}/default`, {
        method: 'PATCH'
      }),

    delete: (id) =>
      request(`/advertisements/${id}`, {
        method: 'DELETE'
      })
  },

  // Promotional Stickers System (Thin promotional strip controlled by Admin)
  stickers: {
    getActive: () =>
      request('/stickers/active', {
        method: 'GET'
      }),

    getAll: () =>
      request('/stickers', {
        method: 'GET'
      }),

    uploadMedia: (formData) =>
      request('/stickers/upload', {
        method: 'POST',
        body: formData
      }),

    create: (payload) =>
      request('/stickers', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    update: (id, payload) =>
      request(`/stickers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      }),

    toggle: (id) =>
      request(`/stickers/${id}/toggle`, {
        method: 'PATCH'
      }),

    delete: (id) =>
      request(`/stickers/${id}`, {
        method: 'DELETE'
      })
  },

  // Role-Based Product Catalog & Admin Authority
  products: {
    getAll: (role = 'Admin') =>
      request('/products?role=' + encodeURIComponent(role), {
        method: 'GET'
      }),

    getVisibleProducts: (role, category) => {
      const params = new URLSearchParams();
      if (role) params.append('role', role);
      if (category && category !== 'All') params.append('category', category);
      const query = params.toString() ? `?${params.toString()}` : '';
      return request(`/products${query}`, {
        method: 'GET'
      });
    },

    create: (payload) =>
      request('/products', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    update: (id, payload) =>
      request(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      }),

    toggleVisibility: (id, payload) =>
      request(`/products/${id}/visibility`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      }),

    toggleStock: (id) =>
      request(`/products/${id}/stock`, {
        method: 'PATCH'
      }),

    delete: (id) =>
      request(`/products/${id}`, {
        method: 'DELETE'
      }),

    uploadImage: (formData) =>
      request('/products/upload', {
        method: 'POST',
        body: formData
      })
  },

  // Master Category Management (Admin Authority + Public Discovery)
  categories: {
    getAll: (includeInactive = false) => {
      const query = includeInactive ? '?includeInactive=true' : '';
      return request(`/categories${query}`, {
        method: 'GET'
      });
    },

    create: (payload) =>
      request('/categories', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    update: (id, payload) =>
      request(`/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      }),

    toggleStatus: (id, status) =>
      request(`/categories/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      }),

    uploadImage: (formData) =>
      request('/categories/upload', {
        method: 'POST',
        body: formData
      }),

    delete: (id) =>
      request(`/categories/${id}`, {
        method: 'DELETE'
      })
  },

  // Orders Management (Customer & Distributor ordering + Admin authority)
  orders: {
    create: (payload) =>
      request('/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    getMyOrders: () =>
      request('/orders/my-orders', {
        method: 'GET'
      }),

    track: (query) =>
      request(`/orders/track/${encodeURIComponent(query)}`, {
        method: 'GET'
      }),

    getAllAdmin: () =>
      request('/orders/admin/all', {
        method: 'GET'
      }),

    updateStatus: (id, status, paymentStatus) =>
      request(`/orders/admin/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status, paymentStatus })
      }),

    uploadPaymentProof: (formData) =>
      request('/orders/upload-payment-proof', {
        method: 'POST',
        body: formData
      }),

    approvePayment: (id) =>
      request(`/orders/admin/${id}/approve-payment`, {
        method: 'PUT'
      }),

    rejectPayment: (id, reason) =>
      request(`/orders/admin/${id}/reject-payment`, {
        method: 'PUT',
        body: JSON.stringify({ reason })
      })
  },

  // Dynamic UPI QR Payment Gateway Service
  payments: {
    createQR: (payload) =>
      request('/payments/create-qr', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    getStatus: (paymentReference) =>
      request(`/payments/status/${paymentReference}`, {
        method: 'GET'
      }),

    cancel: (paymentReference) =>
      request('/payments/cancel', {
        method: 'POST',
        body: JSON.stringify({ paymentReference })
      }),

    getConfig: () =>
      request('/payments/config', {
        method: 'GET'
      })
  },

  // Real-time Notification System for Admin, Customer, and Distributor
  notifications: {
    getAll: () =>
      request('/notifications', {
        method: 'GET'
      }),

    markAsRead: (id) =>
      request(`/notifications/${id}/read`, {
        method: 'PATCH'
      }),

    markAllAsRead: () =>
      request('/notifications/read-all', {
        method: 'PATCH'
      }),

    delete: (id) =>
      request(`/notifications/${id}`, {
        method: 'DELETE'
      })
  },

  // QR-Based Points, Rewards & Cash Redemption System
  rewards: {
    getSettings: () =>
      request('/rewards/settings', { method: 'GET' }),

    getMySummary: () =>
      request('/rewards/my-summary', { method: 'GET' }),

    scanAndClaim: (token) =>
      request('/rewards/scan-and-claim', {
        method: 'POST',
        body: JSON.stringify({ token })
      }),

    getMyHistory: () =>
      request('/rewards/my-history', { method: 'GET' }),

    submitRedemption: (payload) =>
      request('/rewards/redeem', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    redeemProduct: (payload) =>
      request('/rewards/redeem-product', {
        method: 'POST',
        body: JSON.stringify(payload)
      }),

    getMyRedemptions: () =>
      request('/rewards/my-redemptions', { method: 'GET' }),

    // Admin reward endpoints
    admin: {
      getDashboard: () =>
        request('/rewards/admin/dashboard', { method: 'GET' }),

      getTokens: ({ status = 'All', search = '', limit = 150, offset = 0 } = {}) => {
        const params = new URLSearchParams();
        if (status && status !== 'All') params.append('status', status);
        if (search) params.append('search', search);
        params.append('limit', limit);
        params.append('offset', offset);
        return request(`/rewards/admin/tokens?${params.toString()}`, { method: 'GET' });
      },

      generateTokens: (payload) =>
        request('/rewards/admin/tokens/generate', {
          method: 'POST',
          body: JSON.stringify(payload)
        }),

      updateTokenStatus: (id, status) =>
        request(`/rewards/admin/tokens/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status })
        }),

      deleteToken: (id) =>
        request(`/rewards/admin/tokens/${id}`, { method: 'DELETE' }),

      getRedemptions: ({ status = 'All', search = '' } = {}) => {
        const params = new URLSearchParams();
        if (status && status !== 'All') params.append('status', status);
        if (search) params.append('search', search);
        return request(`/rewards/admin/redemptions?${params.toString()}`, { method: 'GET' });
      },

      updateRedemptionStatus: (id, payload) =>
        request(`/rewards/admin/redemptions/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        }),

      getUsers: ({ userType = 'All', search = '' } = {}) => {
        const params = new URLSearchParams();
        if (userType && userType !== 'All') params.append('userType', userType);
        if (search) params.append('search', search);
        return request(`/rewards/admin/users?${params.toString()}`, { method: 'GET' });
      },

      updateSettings: (payload) =>
        request('/rewards/admin/settings', {
          method: 'PUT',
          body: JSON.stringify(payload)
        })
    }
  },

  // Product Warranty QR & Verification System
  warranties: {
    admin: {
      createBatch: (payload) =>
        request('/admin/warranties/batch', {
          method: 'POST',
          body: JSON.stringify(payload)
        }),

      create: (payload) =>
        request('/admin/warranties', {
          method: 'POST',
          body: JSON.stringify(payload)
        }),

      getAll: ({ search = '', status = 'All', warrantyType = 'All', page = 1, limit = 50 } = {}) => {
        const params = new URLSearchParams();
        if (search) params.append('search', search);
        if (status && status !== 'All') params.append('status', status);
        if (warrantyType && warrantyType !== 'All') params.append('warrantyType', warrantyType);
        params.append('page', page);
        params.append('limit', limit);
        return request(`/admin/warranties?${params.toString()}`, { method: 'GET' });
      },

      getById: (id) =>
        request(`/admin/warranties/${id}`, { method: 'GET' }),

      getScans: (id) =>
        request(`/admin/warranties/${id}/scans`, { method: 'GET' }),

      updateStatus: (id, status) =>
        request(`/admin/warranties/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status })
        }),

      delete: (id) =>
        request(`/admin/warranties/${id}`, { method: 'DELETE' })
    },

    verify: (token) =>
      request(`/warranties/verify/${token}`, { method: 'GET' }),

    recordScan: (token) =>
      request(`/warranties/${token}/scan`, { method: 'POST' }),

    activate: (token) =>
      request(`/warranties/${token}/activate`, { method: 'POST' }),

    getMyWarranties: () =>
      request('/my/warranties', { method: 'GET' })
  },
// Live Messaging / Live Chat Endpoints
  chat: {
    getMyConversation: () =>
      request('/chat/my-conversation', { method: 'GET' }),

    getMessages: (conversationId, { limit = 50, beforeId = null } = {}) => {
      const params = new URLSearchParams();
      if (limit) params.append('limit', limit);
      if (beforeId) params.append('beforeId', beforeId);
      return request(`/chat/conversations/${conversationId}/messages?${params.toString()}`, { method: 'GET' });
    },

    sendMessage: ({ conversationId, messageText }) =>
      request('/chat/messages', {
        method: 'POST',
        body: JSON.stringify({ conversationId, messageText })
      }),

    uploadImage: ({ conversationId, file, caption = '' }) => {
      const formData = new FormData();
      formData.append('conversationId', conversationId);
      formData.append('image', file);
      if (caption) formData.append('caption', caption);
      return request('/chat/messages/upload', {
        method: 'POST',
        body: formData
      });
    },

    markAsRead: (conversationId) =>
      request(`/chat/conversations/${conversationId}/read`, { method: 'PATCH' }),

    deleteMessage: (messageId) =>
      request(`/chat/messages/${messageId}`, { method: 'DELETE' }),

    getAdminConversations: ({ userType = 'All', search = '', page = 1, limit = 50 } = {}) => {
      const params = new URLSearchParams();
      if (userType && userType !== 'All') params.append('userType', userType);
      if (search) params.append('search', search);
      params.append('page', page);
      params.append('limit', limit);
      return request(`/chat/admin/conversations?${params.toString()}`, { method: 'GET' });
    },

    getUnreadCount: () =>
      request('/chat/unread-count', { method: 'GET' })
  },

  // Persistent Images Storage Endpoints
  images: {
    upload: (formData) =>
      request('/images', {
        method: 'POST',
        body: formData
      }),

    getAll: () =>
      request('/images', { method: 'GET' }),

    getById: (id) =>
      request(`/images/${id}`, { method: 'GET' }),

    delete: (id) =>
      request(`/images/${id}`, { method: 'DELETE' })
  },

  // Live Top Buyer Ranking System (Retailer Leaderboard & Admin Monitor)
  rankings: {
    getRetailerRanking: () =>
      request('/rankings/retailer', { method: 'GET' }),

    admin: {
      getRetailerRankings: (params = {}) => {
        const qs = new URLSearchParams();
        if (params.search && params.search.trim()) qs.append('search', params.search.trim());
        if (params.filter && params.filter !== 'all') qs.append('filter', params.filter);
        if (params.sortBy) qs.append('sortBy', params.sortBy);
        if (params.sortDir) qs.append('sortDir', params.sortDir);
        if (params.page) qs.append('page', String(params.page));
        if (params.limit) qs.append('limit', String(params.limit));
        const queryString = qs.toString();
        return request(`/rankings/admin/retailers${queryString ? `?${queryString}` : ''}`, { method: 'GET' });
      },

      getRetailerOrderAudit: (retailerId) =>
        request(`/rankings/admin/retailers/${encodeURIComponent(retailerId)}/orders`, { method: 'GET' })
    }
  },

  // Distributor Credit Payment System Endpoints
  credits: {
    getMyCredit: () =>
      request('/credits/my-credit', { method: 'GET' }),

    getDistributorsCredit: (query = '', role = 'ALL') => {
      const q = new URLSearchParams();
      if (query && query.trim()) q.append('query', query.trim());
      if (role && role !== 'ALL') q.append('role', role);
      const qs = q.toString();
      return request(`/credits/admin/distributors${qs ? `?${qs}` : ''}`, { method: 'GET' });
    },

    getDistributorLedger: (distributorId, params = {}) => {
      const qs = new URLSearchParams();
      if (params.search) qs.append('search', params.search);
      if (params.type && params.type !== 'ALL') qs.append('type', params.type);
      if (params.startDate) qs.append('startDate', params.startDate);
      if (params.endDate) qs.append('endDate', params.endDate);
      if (params.sort) qs.append('sort', params.sort);
      if (params.page) qs.append('page', params.page);
      if (params.limit) qs.append('limit', params.limit);
      const queryString = qs.toString();
      return request(`/credits/admin/ledger/${encodeURIComponent(distributorId)}${queryString ? `?${queryString}` : ''}`, { method: 'GET' });
    },

    adjustCredit: (data) =>
      request('/credits/admin/adjust', {
        method: 'POST',
        body: JSON.stringify(data)
      }),

    settlePayment: (data) =>
      request('/credits/admin/settle-payment', {
        method: 'POST',
        body: JSON.stringify(data)
      }),

    getInterestSettings: () =>
      request('/credits/admin/interest-settings', { method: 'GET' }),

    updateInterestSettings: (data) =>
      request('/credits/admin/interest-settings', {
        method: 'PUT',
        body: JSON.stringify(data)
      }),

    updateDistributorInterest: (distributorId, data) =>
      request(`/credits/admin/distributor-interest/${encodeURIComponent(distributorId)}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      }),

    runDailyInterest: (data = {}) =>
      request('/credits/admin/calculate-interest', {
        method: 'POST',
        body: JSON.stringify(data)
      }),

    getDistributorInterestHistory: (distributorId) =>
      request(`/credits/admin/interest-history/${encodeURIComponent(distributorId)}`, { method: 'GET' })
  },

  distribution: {
    // Geography
    getStates: () => request('/distribution/geo/states'),
    getDistricts: (stateId) => request(`/distribution/geo/districts/${stateId}`),
    getAreas: (districtId) => request(`/distribution/geo/areas/${districtId}`),
    createDistrict: (data) => request('/distribution/geo/districts', { method: 'POST', body: JSON.stringify(data) }),
    createArea: (data) => request('/distribution/geo/areas', { method: 'POST', body: JSON.stringify(data) }),

    // Network Tree
    getNetworkTree: () => request('/distribution/network/tree'),

    // Dashboards
    getSuperAdminDashboard: () => request('/distribution/dashboard/super-admin'),
    getStateDashboard: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/dashboard/state${q ? `?${q}` : ''}`);
    },
    getDistrictDashboard: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/dashboard/district${q ? `?${q}` : ''}`);
    },
    getAreaDashboard: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/dashboard/area${q ? `?${q}` : ''}`);
    },
    getRetailerDashboard: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/dashboard/retailer${q ? `?${q}` : ''}`);
    },

    // Accounts CRUD
    getAccounts: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/accounts${q ? `?${q}` : ''}`);
    },
    createAccount: (data) => request('/distribution/accounts/create', { method: 'POST', body: JSON.stringify(data) }),
    updateAccount: (id, data) => request(`/distribution/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateAccountStatus: (id, data) => request(`/distribution/accounts/${id}/status`, { method: 'PATCH', body: JSON.stringify(data) }),
    resetPassword: (id) => request(`/distribution/accounts/${id}/reset-password`, { method: 'POST' }),
    transferTerritory: (id, data) => request(`/distribution/accounts/${id}/transfer`, { method: 'POST', body: JSON.stringify(data) }),

    // Invoices & Payments
    getInvoices: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/invoices${q ? `?${q}` : ''}`);
    },
    createInvoice: (data) => request('/distribution/invoices', { method: 'POST', body: JSON.stringify(data) }),
    getPayments: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/payments${q ? `?${q}` : ''}`);
    },
    recordPayment: (data) => request('/distribution/payments/record', { method: 'POST', body: JSON.stringify(data) }),
    getSettlements: () => request('/distribution/settlements'),

    // Reliability
    getReliabilityScores: () => request('/distribution/reliability-scores'),
    getUserReliability: (userId) => request(`/distribution/reliability/${userId}`),

    // Reports & Logs
    getReportsSummary: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/reports/summary${q ? `?${q}` : ''}`);
    },
    getAuditLogs: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/distribution/audit-logs${q ? `?${q}` : ''}`);
    },

    // Password Change
    changePassword: (data) => request('/distribution/change-password', { method: 'POST', body: JSON.stringify(data) })
  }
};

export default api;
