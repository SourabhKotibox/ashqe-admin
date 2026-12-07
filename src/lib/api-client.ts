import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { mustChangePasswordFromAuthPayload, writeMustChangePasswordFlag } from "@/lib/creator-access";

// Production: same-origin `/api/...` (avoids wrong VITE_API_URL / double host).
// Local: set VITE_API_URL=http://localhost:3000 in .env.local
let baseUrl = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "" : "http://localhost:3000");
let getAuthToken = () => localStorage.getItem("appAccessToken");

export const getActiveProfileId = (): string | null => {
  try {
    const p = localStorage.getItem('ott_active_profile');
    return p ? JSON.parse(p).id || null : null;
  } catch {
    return null;
  }
};

type UploadProgress = {
  loaded: number;
  total: number;
};

type ApiOptions = RequestInit & {
  onUploadProgress?: (progress: UploadProgress) => void;
  useAdminToken?: boolean;
};

// Must match Settings.awsBucket / awsRegion on the API, since the DB stores
// bare object keys and the bucket host is prepended here.
const S3_PUBLIC_BASE = (
  import.meta.env.VITE_S3_PUBLIC_BASE || "https://ashqe-bucket-v1.s3.ap-south-1.amazonaws.com"
).replace(/\/$/, "");

export const getImageUrl = (filePath) => {
  if (!filePath) return "";

  if (filePath.startsWith("http") || filePath.startsWith("data:") || filePath.startsWith("blob:")) {
    // Old bug: S3 files were saved as https://ashqe.app/uploads/media/...
    // Rewrite those to the real S3 public URL.
    const m = filePath.match(/^https?:\/\/(?:www\.)?ashqe\.app\/uploads\/(media\/.+)$/i);
    if (m) {
      return `${S3_PUBLIC_BASE}/${m[1]}`;
    }
    return filePath;
  }

  // Static frontend assets (logo, favicon, etc.) — keep as-is
  if (filePath === "/logo.png" || filePath === "/favicon.png" || filePath.startsWith("/assets/"))
    return filePath;

  // Local uploads
  if (filePath.startsWith("/uploads/") || filePath.startsWith("uploads/")) {
    const cleanPath = filePath.startsWith("/") ? filePath.slice(1) : filePath;
    // Rewrite /uploads/media/* → S3 (current production storage)
    if (cleanPath.startsWith("uploads/media/") || cleanPath.startsWith("media/")) {
      const key = cleanPath.replace(/^uploads\//, "");
      return `${S3_PUBLIC_BASE}/${key}`;
    }
    const origin = String(baseUrl || "").replace(/\/api\/?$/, "") || "https://ashqe.app";
    return `${origin}/${cleanPath}`;
  }

  const cleanPath = filePath.startsWith("/") ? filePath.slice(1) : filePath;

  // S3 object keys look like "media/folder/file.png" (no uploads/ prefix)
  if (!cleanPath.startsWith("uploads/")) {
    return `${S3_PUBLIC_BASE}/${cleanPath}`;
  }

  const origin = String(baseUrl || "").replace(/\/api\/?$/, "") || "https://ashqe.app";
  return `${origin}/uploads/${cleanPath}`;
};

export const setBaseUrl = (url) => {
  baseUrl = url;
};

export const getApiBaseUrl = () => baseUrl;

export const setAuthTokenGetter = (getter) => {
  getAuthToken = getter;
};

const api = async (
  endpoint,
  options: ApiOptions = {}
) => {
  console.log("Calling api endpoint: ", endpoint, "with options: ", options);
  const headers: Record<string, string> = {
    ...options.headers,
  } as Record<string, string>;

  // Make sure endpoint starts with /api, add it if it doesn't
  const finalEndpoint = endpoint.startsWith("/api") ? endpoint : `/api${endpoint}`;

  const isAppRoute =
    finalEndpoint.startsWith("/api/app/") ||
    finalEndpoint.startsWith("/app/") ||
    finalEndpoint.startsWith("/api/like/") ||
    finalEndpoint.startsWith("/api/wishlist") ||
    finalEndpoint.startsWith("/api/views/") ||
    finalEndpoint.startsWith("/api/share/") ||
    finalEndpoint.startsWith("/api/web/") ||
    finalEndpoint.startsWith("/api/web-") ||
    finalEndpoint.startsWith("/web-") ||
    finalEndpoint.startsWith("/api/explore") ||
    finalEndpoint.startsWith("/explore") ||
    finalEndpoint.startsWith("/api/search") ||
    finalEndpoint.startsWith("/search") ||
    finalEndpoint.startsWith("/api/home") ||
    finalEndpoint.startsWith("/home");
  
  // Choose token based on route prefix, unless explicitly overridden
  const defaultTokenKey = isAppRoute ? "appAccessToken" : "adminAccessToken";
  const tokenKey = options.useAdminToken ? "adminAccessToken" : defaultTokenKey;
  
  let token = localStorage.getItem(tokenKey);
  if (!token) {
    // Fallback if the primary token is missing (useful for testing app routes in admin panel)
    token = localStorage.getItem(tokenKey === "appAccessToken" ? "adminAccessToken" : "appAccessToken");
  }

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  // Only set Content-Type to application/json if we're not sending FormData
  if (
  options.body &&
  !(options.body instanceof FormData)
) {
  headers["Content-Type"] = "application/json";
}
  const requestBody = options.body;
  // If we have FormData and onUploadProgress, use XMLHttpRequest for progress tracking
  if (options.body instanceof FormData && options.onUploadProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();

      xhr.open(options.method || "POST", `${baseUrl}${finalEndpoint}`);
      
      // Set headers (except Content-Type for FormData)
      Object.keys(headers).forEach(key => {
        xhr.setRequestHeader(key, headers[key]);
      });

      xhr.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable) {
          options.onUploadProgress?.({
            loaded: event.loaded,
            total: event.total,
          });
        }
      });

      xhr.addEventListener("load", () => {
        try {
          const data = JSON.parse(xhr.responseText);
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data);
          } else {
            reject(new Error(data.error || data.message || `API request failed (${xhr.status})`));
          }
        } catch (e) {
          const snippet = String(xhr.responseText || "").replace(/\s+/g, " ").slice(0, 140);
          reject(
            new Error(
              `Failed to parse response (${xhr.status}). ` +
                (snippet
                  ? snippet
                  : "Empty/HTML response — usually nginx timeout on large proxy uploads. Prefer direct S3.")
            )
          );
        }
      });

      xhr.addEventListener("error", () => reject(new Error("Network error")));
      xhr.addEventListener("abort", () => reject(new Error("Request aborted")));

      xhr.send(requestBody as XMLHttpRequestBodyInit);
    });
  }

  // For FormData requests, remove Content-Type header to let browser set it with boundary
  const fetchHeaders = { ...headers };
  if (options.body instanceof FormData) {
    delete fetchHeaders["Content-Type"];
  }

  const fullUrl = `${baseUrl}${finalEndpoint}`;
  console.log("Calling fetch to: ", fullUrl, "with headers: ", fetchHeaders);
  const res = await fetch(fullUrl, {
    ...options,
    headers: fetchHeaders,
  });
  console.log("Got response from fetch: ", res);

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    console.error("Error in fetch response: ", res, errorData);
    // Token expired or invalid — clear session and redirect to home (login modal)
    if (res.status === 401) {
      const msg = (errorData.message || errorData.error || "").toLowerCase();
      if (msg.includes("expired") || msg.includes("invalid signature") || msg.includes("no authorization") || msg.includes("jwt")) {
        if (isAppRoute) {
          // Clear all app session keys (both streaming-home and public-auth variants)
          localStorage.removeItem("appAccessToken");
          localStorage.removeItem("appUser");
          localStorage.removeItem("accessToken");
          localStorage.removeItem("user");
          window.location.href = "/";
        } else {
          localStorage.removeItem("adminAccessToken");
          localStorage.removeItem("adminRefreshToken");
          window.location.href = "/admin/login";
        }
        return;
      }
    }
    const apiError: any = new Error(errorData.message || errorData.error || "API request failed");
    apiError.details = errorData;
    apiError.status = res.status;
    throw apiError;
  }

  return res.json();
};

/** Shared request helper (used by feature modules such as lib/partner-api.ts). */
export { api as apiRequest };

// Auth
export const login = async (email, password) => {
  return api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
};

export const logout = async () => {
  const refreshToken = localStorage.getItem("adminRefreshToken");
  return api("/api/auth/logout", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });
};

export const deleteAccount = async () => {
  // End-user (app + web) account deletion — requires appAccessToken
  return api("/api/app/account", {
    method: "DELETE",
  });
};

export const getMe = async () => {
  try {
    const response = await api("/api/auth/me", {
      method: "GET",
    });
    return response.user;
  } catch (error: any) {
    console.error("getMe error:", error);
    // If it's a 401 Unauthorized, return null
    if (error.message?.includes("Unauthorized") || error.message?.includes("401")) {
      return null;
    }
    throw error;
  }
};

// Users
export const getUsersList = async (options) => {
  const params = new URLSearchParams();
  if (options?.search) params.set("search", options.search);
  if (options?.plan) params.set("plan", options.plan);
  if (options?.page) params.set("page", String(options.page));
  if (options?.limit) params.set("limit", String(options.limit));
  return api(`/api/users?${params.toString()}`);
};

export const getUserById = async (id) => {
  return api(`/api/users/${id}`);
};

export const updateUser = async (id, data) => {
  return api(`/api/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
};

export const banUser = async (id, reason) => {
  return api(`/api/users/${id}/ban`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
};

export const unbanUser = async (id) => {
  return api(`/api/users/${id}/unban`, { method: "POST" });
};

export const deleteUser = async (id) => {
  return api(`/api/users/${id}`, { method: "DELETE" });
};

// Hooks
export const useLogin = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ email, password }) =>
      login(email, password),
    onSuccess: (data) => {
      localStorage.setItem("adminAccessToken", data.accessToken);
      if (data.refreshToken) {
        localStorage.setItem("adminRefreshToken", data.refreshToken);
      }
      writeMustChangePasswordFlag(mustChangePasswordFromAuthPayload(data));
      // Don't wipe the whole cache — only drop auth/user so dashboard loads faster
      queryClient.removeQueries({ queryKey: ["me"] });
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
};

export const useLogout = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: () => logout(),
    onSuccess: () => {
      localStorage.removeItem("adminAccessToken");
      localStorage.removeItem("adminRefreshToken");
      queryClient.clear();
    },
  });
};

export const useDeleteAccount = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: () => deleteAccount(),
    onSuccess: () => {
      localStorage.removeItem("appAccessToken");
      localStorage.removeItem("refreshToken");
      queryClient.clear();
    },
  });
};

export const useGetMe = () => {
  const token = typeof window !== "undefined" ? localStorage.getItem("adminAccessToken") : null;
  return useQuery({
    queryKey: ["me"],
    queryFn: getMe,
    enabled: !!token,
    retry: 1,
    staleTime: 60_000,
  });
};

export const useGetUsersList = (options) => {
  return useQuery({
    queryKey: ["users-list", options],
    queryFn: () => getUsersList(options),
  });
};

export const useGetUserById = (id) => {
  return useQuery({
    queryKey: ["user", id],
    queryFn: async () => {
      const result = await getUserById(id);
      return result.data;
    },
    enabled: !!id,
  });
};

export const useUpdateUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }) =>
      updateUser(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users-list"] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
    },
  });
};

export const useBanUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, reason }) =>
      banUser(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users-list"] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
    },
  });
};

export const useUnbanUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: unbanUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users-list"] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
    },
  });
};

export const useDeleteUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users-list"] });
    },
  });
};

// Languages
export const getLanguagesList = async (options?: { search?: string }) => {
  const params = new URLSearchParams();
  if (options?.search) params.set("search", options.search);
  const qs = params.toString();
  return api(`/languages${qs ? `?${qs}` : ""}`);
};

export const getLanguageById = async (id) => {
  return api(`/languages/${id}`);
};

export const createLanguage = async (formData, options) => {
  return api("/languages", {
    method: "POST",
    body: formData,
    ...options,
  });
};

export const updateLanguage = async (id, formData, options) => {
  return api(`/languages/${id}`, {
    method: "PUT",
    body: formData,
    ...options,
  });
};

export const deleteLanguage = async (id) => {
  return api(`/languages/${id}`, { method: "DELETE" });
};

// Hooks
export const useGetLanguagesList = () => {
  return useQuery({
    queryKey: ["languages-list"],
    queryFn: () => getLanguagesList(),
  });
};

export const useGetLanguageById = (id) => {
  return useQuery({
    queryKey: ["language", id],
    queryFn: () => getLanguageById(id),
    enabled: !!id,
  });
};

export const useCreateLanguage = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ data, onUploadProgress }) => 
      createLanguage(data, { onUploadProgress }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["languages-list"] });
    },
  });
};

export const useUpdateLanguage = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data, onUploadProgress }) => 
      updateLanguage(id, data, { onUploadProgress }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["languages-list"] });
    },
  });
};

export const useDeleteLanguage = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteLanguage,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["languages-list"] });
    },
  });
};

// Promotions
export const getPromotionsList = async (options) => {
  const params = new URLSearchParams();
  if (options?.page) params.set("page", options.page.toString());
  if (options?.limit) params.set("limit", options.limit.toString());
  return api(`/promotions?${params.toString()}`);
};

export const getActivePromotion = async () => {
  return api("/promotions/active");
};

export const getPromotionById = async (id) => {
  return api(`/promotions/${id}`);
};

export const createPromotion = async (data, options) => {
  return api("/promotions", {
    method: "POST",
    body: data,
    ...options,
  });
};

export const updatePromotion = async (id, data, options) => {
  return api(`/promotions/${id}`, {
    method: "PUT",
    body: data,
    ...options,
  });
};

export const deletePromotion = async (id) => {
  return api(`/promotions/${id}`, { method: "DELETE" });
};

export const bulkDeletePromotions = async (ids) => {
  return api('/promotions/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

// Hooks
export const useGetPromotionsList = (options) => {
  return useQuery({
    queryKey: ["promotions-list", options],
    queryFn: () => getPromotionsList(options),
  });
};

export const useGetActivePromotion = () => {
  return useQuery({
    queryKey: ["promotion-active"],
    queryFn: getActivePromotion,
  });
};

export const useGetPromotionById = (id) => {
  return useQuery({
    queryKey: ["promotion", id],
    queryFn: async () => {
      const result = await getPromotionById(id);
      return result.data;
    },
    enabled: !!id,
  });
};

export const useCreatePromotion = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ data, onUploadProgress }) => 
      createPromotion(data, { onUploadProgress }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["promotions-list"] });
      queryClient.invalidateQueries({ queryKey: ["promotion-active"] });
    },
  });
};

export const useUpdatePromotion = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data, onUploadProgress }) => 
      updatePromotion(id, data, { onUploadProgress }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["promotions-list"] });
      queryClient.invalidateQueries({ queryKey: ["promotion-active"] });
    },
  });
};

export const useDeletePromotion = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deletePromotion,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["promotions-list"] });
      queryClient.invalidateQueries({ queryKey: ["promotion-active"] });
    },
  });
};

export const useBulkDeletePromotions = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeletePromotions,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["promotions-list"] });
      queryClient.invalidateQueries({ queryKey: ["promotion-active"] });
    },
  });
};

// Home Page
export const getHomePage = async (options) => {
  const params = new URLSearchParams();
  if (options?.platform) params.set("platform", options.platform);
  if (options?.limit) params.set("limit", options.limit.toString());
  return api(`/home?${params.toString()}`);
};

// Banner Shows
export const getBannersList = async (options) => {
  const params = new URLSearchParams();
  if (options?.admin) params.set("admin", "true");
  if (options?.platform) params.set("platform", options.platform);
  return api(`/banners?${params.toString()}`);
};

export const getBannerById = async (bannerId) => {
  return api(`/banners/item/${bannerId}`);
};

export const updateBanner = async (
  bannerId,
  data,
  options
) => {
  return api(`/banners/item/${bannerId}`, {
    method: "PUT",
    body: data,
    ...options,
  });
};

export const deleteBanner = async (bannerId) => {
  return api(`/banners/item/${bannerId}`, { method: "DELETE" });
};

export const bulkDeleteBanners = async (ids) => {
  return api("/banners/bulk-delete", {
    method: "POST",
    body: JSON.stringify({ ids }),
    headers: { "Content-Type": "application/json" },
  });
};

export const createBannerFromContent = async (data: {
  contentId: string;
  contentSource: "movie" | "tvShow" | "content";
  title?: string;
  subtitle?: string;
  description?: string;
  ctaText?: string;
  ctaLink?: string;
  position?: number;
  isActive?: boolean;
}) => {
  return api("/banners/from-content", {
    method: "POST",
    body: JSON.stringify(data),
    headers: { "Content-Type": "application/json" },
  });
};

export const useGetBannersList = (options) => {
  return useQuery({
    queryKey: ["banners-list", options],
    queryFn: () => getBannersList(options),
  });
};

export const useGetBannerById = (bannerId) => {
  return useQuery({
    queryKey: ["banner", bannerId],
    queryFn: async () => {
      const result = await getBannerById(bannerId);
      return result.data;
    },
    enabled: !!bannerId,
  });
};

export const useCreateBannerFromContent = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (data) => createBannerFromContent(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["banners-list"] });
    },
  });
};

export const useUpdateBanner = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({
      bannerId,
      data,
      onUploadProgress,
    }) => updateBanner(bannerId, data, { onUploadProgress }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["banners-list"] });
      queryClient.invalidateQueries({ queryKey: ["banner", variables.bannerId] });
    },
  });
};

export const useDeleteBanner = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteBanner,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["banners-list"] });
    },
  });
};

export const useBulkDeleteBanners = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: bulkDeleteBanners,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["banners-list"] });
    },
  });
};

export const useGetHomePage = (options) => {
  return useQuery({
    queryKey: ["home-page", options],
    queryFn: () => getHomePage(options),
  });
};

export const getWebHome = async () => {
  return api(`/web-home`);
};

export const useGetWebHome = () => {
  return useQuery({
    queryKey: ["web-home"],
    queryFn: async () => {
      const res = await getWebHome();
      return res.data;
    },
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
};

export const getWebAllContent = async () => {
  return api(`/web-all-content`);
};

export const useGetWebAllContent = () => {
  return useQuery({
    queryKey: ["web-all-content"],
    queryFn: async () => {
      const res = await getWebAllContent();
      return res.data;
    },
  });
};

export const getWebBrowse = async (options: { type: string, genre?: string, page?: number, search?: string, limit?: number, section?: string }) => {
  const params = new URLSearchParams();
  if (options.type) params.set("type", options.type);
  if (options.genre && options.genre !== "All") params.set("genre", options.genre);
  if (options.page) params.set("page", options.page.toString());
  if (options.search) params.set("search", options.search);
  if (options.limit) params.set("limit", options.limit.toString());
  if (options.section) params.set("section", options.section);
  return api(`/web-browse?${params.toString()}`);
};

export const useGetWebBrowse = (options: { type: string, genre?: string, page?: number, search?: string, limit?: number, section?: string }, enabled = true) => {
  return useQuery({
    queryKey: ["web-browse", options],
    queryFn: async () => {
      const res = await getWebBrowse(options);
      return res.data;
    },
    enabled,
  });
};

export const getWebDetail = async (contentId: string) => {
  return api(`/web-detail/${contentId}`);
};

export const useGetWebDetail = (contentId: string) => {
  return useQuery({
    queryKey: ["web-detail", contentId],
    queryFn: async () => {
      if (!contentId) throw new Error("Missing contentId");
      const res = await getWebDetail(contentId);
      return res.data;
    },
    enabled: !!contentId,
  });
};

// Categories
export const getCategoriesList = async (options) => {
  const params = new URLSearchParams();
  if (options?.admin) params.set("admin", "true");
  if (options?.page) params.set("page", options.page.toString());
  if (options?.limit) params.set("limit", options.limit.toString());
  if (options?.scope) params.set("scope", options.scope);
  return api(`/categories?${params.toString()}`);
};

export const getCategoriesWithContent = async () => {
  return api("/categories/with-content");
};

export const getCategoryById = async (categoryId) => {
  return api(`/categories/item/${categoryId}`);
};

export const createCategory = async (data, options = {}) => {
  return api("/categories", {
    method: "POST",
    body: data,
    ...options,
  });
};

export const updateCategory = async (categoryId, data, options = {}) => {
  return api(`/categories/item/${categoryId}`, {
    method: "PUT",
    body: data,
    ...options,
  });
};

export const deleteCategory = async (categoryId) => {
  return api(`/categories/item/${categoryId}`, { method: "DELETE" });
};

export const bulkDeleteCategories = async (ids) => {
  return api("/categories/bulk-delete", {
    method: "POST",
    body: JSON.stringify({ ids }),
    headers: { "Content-Type": "application/json" },
  });
};

// Hooks
export const useGetCategoriesList = (options: { enabled?: boolean; [key: string]: any } = {}) => {
  const { enabled = true, ...query } = options;
  return useQuery({
    queryKey: ["categories-list", query],
    queryFn: () => getCategoriesList(query),
    enabled,
  });
};

export const useGetCategoriesWithContent = () => {
  return useQuery({
    queryKey: ["categories-with-content"],
    queryFn: getCategoriesWithContent,
  });
};

export const useGetCategoryById = (categoryId) => {
  return useQuery({
    queryKey: ["category", categoryId],
    queryFn: async () => {
      const result = await getCategoryById(categoryId);
      return result.data;
    },
    enabled: !!categoryId,
  });
};

export const useCreateCategory = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ data }) =>
      createCategory(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories-list"] });
    },
  });
};

export const useUpdateCategory = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ categoryId, data }) =>
      updateCategory(categoryId, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["categories-list"] });
      queryClient.invalidateQueries({ queryKey: ["category", variables.categoryId] });
    },
  });
};

export const useDeleteCategory = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories-list"] });
    },
  });
};

export const useBulkDeleteCategories = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: bulkDeleteCategories,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories-list"] });
    },
  });
};

// Notification Templates
export const getNotificationTemplates = async () => {
  return api("/notification-templates");
};

export const getNotificationTemplateById = async (templateId: string) => {
  return api(`/notification-templates/item/${templateId}`);
};

export const createNotificationTemplate = async (data: any, options?: ApiOptions) => {
  return api("/notification-templates", {
    method: "POST",
    body: JSON.stringify(data),
    ...options,
  });
};

export const updateNotificationTemplate = async (templateId: string, data: any, options?: ApiOptions) => {
  return api(`/notification-templates/item/${templateId}`, {
    method: "PUT",
    body: JSON.stringify(data),
    ...options,
  });
};

export const toggleNotificationTemplateStatus = async (templateId: string) => {
  return api(`/notification-templates/item/${templateId}/toggle-status`, {
    method: "PATCH",
  });
};

export const deleteNotificationTemplate = async (templateId: string) => {
  return api(`/notification-templates/item/${templateId}`, {
    method: "DELETE",
  });
};

export const useGetNotificationTemplates = () => {
  return useQuery({
    queryKey: ["notification-templates"],
    queryFn: getNotificationTemplates,
  });
};

export const useGetNotificationTemplateById = (templateId?: string) => {
  return useQuery({
    queryKey: ["notification-template", templateId],
    queryFn: () => getNotificationTemplateById(templateId!),
    enabled: !!templateId,
  });
};

export const useCreateNotificationTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { data: any }>({
    mutationFn: ({ data }) => createNotificationTemplate(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
    },
  });
};

export const useUpdateNotificationTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { templateId: string; data: any }>({
    mutationFn: ({ templateId, data }) => updateNotificationTemplate(templateId, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
      queryClient.invalidateQueries({ queryKey: ["notification-template", variables.templateId] });
    },
  });
};

export const useToggleNotificationTemplateStatus = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: (templateId) => toggleNotificationTemplateStatus(templateId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
    },
  });
};

export const useDeleteNotificationTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: (templateId) => deleteNotificationTemplate(templateId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
    },
  });
};

// Pages API
export const getPages = async (options?: { page?: number; limit?: number; admin?: boolean }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.admin) params.set('admin', 'true');
  return api(`/pages?${params.toString()}`);
};

export const getPageBySlug = async (slug: string) => {
  return api(`/pages/${slug}`);
};

export const getPageById = async (id: string) => {
  return api(`/pages/item/${id}`);
};

export const createPage = async (data: any) => {
  return api('/pages', {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' }
  });
};

export const updatePage = async (id: string, data: any) => {
  return api(`/pages/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' }
  });
};

export const deletePage = async (id: string) => {
  return api(`/pages/${id}`, { method: 'DELETE' });
};

export const bulkDeletePages = async (ids: string[]) => {
  return api('/pages/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
    headers: { 'Content-Type': 'application/json' }
  });
};

export const useGetPages = (options?: { page?: number; limit?: number; admin?: boolean }) => {
  return useQuery({
    queryKey: ['pages', options],
    queryFn: () => getPages(options)
  });
};

export const useGetPageBySlug = (slug: string) => {
  return useQuery({
    queryKey: ['page', slug],
    queryFn: () => getPageBySlug(slug)
  });
};

export const useGetPageById = (id: string) => {
  return useQuery({
    queryKey: ['page-detail', id],
    queryFn: async () => {
      const res = await getPageById(id);
      return res.data;
    },
    enabled: !!id && id !== 'new',
  });
};

export const useCreatePage = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createPage,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pages'] });
    }
  });
};

export const useUpdatePage = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updatePage(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pages'] });
    }
  });
};

export const useDeletePage = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deletePage,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pages'] });
    }
  });
};

export const useBulkDeletePages = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: bulkDeletePages,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pages'] });
    }
  });
};

// Ads API
export const getAds = async (options?: any) => {
  const params = new URLSearchParams();
  if (options?.adType) params.set('adType', options.adType);
  if (options?.placement) params.set('placement', options.placement);
  if (options?.status) params.set('status', options.status);
  return api(`/ads?${params.toString()}`);
};

export const createAd = async (data: any) => {
  return api('/ads', {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' }
  });
};

export const updateAd = async (id: string, data: any) => {
  return api(`/ads/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' }
  });
};

export const deleteAd = async (id: string) => {
  return api(`/ads/${id}`, { method: 'DELETE' });
};

export const bulkDeleteAds = async (ids: string[]) => {
  return api('/ads/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
    headers: { 'Content-Type': 'application/json' }
  });
};

export const useGetAds = (options?: any) => {
  return useQuery({
    queryKey: ['ads', options],
    queryFn: () => getAds(options)
  });
};

export const getPublicAds = async (options?: { placement?: string; targetContentType?: string }) => {
  const params = new URLSearchParams();
  if (options?.placement) params.set('placement', options.placement);
  if (options?.targetContentType) params.set('targetContentType', options.targetContentType);
  return api(`/public/ads?${params.toString()}`);
};

export const useGetPublicAds = (options?: { placement?: string; targetContentType?: string }) => {
  return useQuery({
    queryKey: ['public-ads', options],
    queryFn: () => getPublicAds(options),
    staleTime: 5 * 60 * 1000,
  });
};

export const getPublicNotifications = async () => ({ success: true, data: [] });

export const useGetPublicNotifications = () => {
  return useQuery({
    queryKey: ['public-notifications'],
    queryFn: getPublicNotifications,
    staleTime: Infinity,
    initialData: { success: true, data: [] },
    retry: false,
  });
};

export const useCreateAd = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createAd,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ads'] });
    }
  });
};

export const useUpdateAd = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateAd(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ads'] });
    }
  });
};

export const useDeleteAd = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteAd,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ads'] });
    }
  });
};

export const useBulkDeleteAds = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteAds,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ads'] });
    }
  });
};

export const getAdAnalytics = async () => api('/ads/analytics');

export const useGetAdAnalytics = () => {
  return useQuery({
    queryKey: ['ad-analytics'],
    queryFn: getAdAnalytics,
    staleTime: 2 * 60 * 1000,
    retry: false,
  });
};

export const recordAdInteraction = async (id: string, action: 'click' | 'impression') => {
  return api(`/app/ads/${id}/interaction`, {
    method: 'POST',
    body: JSON.stringify({ action }),
    headers: { 'Content-Type': 'application/json' },
  });
};



// Settings
export const getSettings = async () => {
  const response = await api("/settings");
  return response.data;
};

export const updateSettingsData = async (data: Record<string, any>) => {
  const response = await api("/settings", {
    method: "PUT",
    body: JSON.stringify(data),
  });
  return response?.data ?? response;
};

/** SMS/OTP save — tries dedicated route, falls back to PUT /settings */
export const updateSmsSettingsData = async (data: Record<string, any>) => {
  try {
    const response = await api("/settings/sms-otp", {
      method: "PUT",
      body: JSON.stringify(data),
    });
    // api() returns { success, data } — unwrap data, keep debug
    if (response?.data && typeof response.data === "object") {
      return { ...response.data, success: response.success !== false };
    }
    return response?.data ?? response;
  } catch (err: any) {
    const msg = String(err?.message || "");
    // Older API builds don't have /settings/sms-otp yet
    if (/not found|404/i.test(msg)) {
      const response = await api("/settings", {
        method: "PUT",
        body: JSON.stringify(data),
      });
      if (response?.data && typeof response.data === "object") {
        return { ...response.data, success: response.success !== false };
      }
      return response?.data ?? response;
    }
    throw err;
  }
};

export const uploadSettingsLogos = async (formData: FormData) => {
  const response = await api("/settings/upload-logos", {
    method: "POST",
    body: formData,
  });
  return response.data;
};

export const useGetSettings = () => {
  return useQuery({
    queryKey: ["settings"],
    queryFn: getSettings,
    retry: 1,
    staleTime: 1000 * 60 * 5,
  });
};

export const useUpdateSettings = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, Record<string, any>>({
    mutationFn: (data) => updateSettingsData(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });
};

export const useUploadSettingsLogos = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, FormData>({
    mutationFn: (formData) => uploadSettingsLogos(formData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });
};

// Email Diagnostics
export const getEmailStatus = async () => {
  return api("/settings/email-status");
};

export const testEmail = async (to: string) => {
  return api("/settings/test-email", {
    method: "POST",
    body: JSON.stringify({ to }),
  });
};

export const useGetEmailStatus = () => {
  return useQuery({
    queryKey: ["email-status"],
    queryFn: getEmailStatus,
    retry: 1,
  });
};

export const useTestEmail = () => {
  return useMutation<any, Error, string>({
    mutationFn: (to) => testEmail(to),
  });
};

// Genres
export const getGenres = async (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.admin) params.append('admin', 'true');
  if (options?.search) params.append('search', options.search);
  return api(`/genres?${params.toString()}`);
};

export const getGenreById = async (id: string) => {
  return api(`/genres/item/${id}`);
};

export const createGenre = async (formData: FormData) => {
  return api('/genres', {
    method: 'POST',
    body: formData,
  });
};

export const updateGenre = async (id: string, formData: FormData) => {
  return api(`/genres/item/${id}`, {
    method: 'PUT',
    body: formData,
  });
};

export const deleteGenre = async (id: string) => {
  return api(`/genres/item/${id}`, { method: 'DELETE' });
};

export const bulkDeleteGenres = async (ids: string[]) => {
  return api('/genres/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetGenres = (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  return useQuery({
    queryKey: ['genres', options],
    queryFn: () => getGenres(options)
  });
};

export const useGetGenreById = (id: string) => {
  return useQuery({
    queryKey: ['genre', id],
    queryFn: () => getGenreById(id),
    enabled: !!id
  });
};

export const useCreateGenre = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createGenre,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['genres'] });
    }
  });
};

export const useUpdateGenre = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateGenre(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['genres'] });
    }
  });
};

export const useDeleteGenre = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteGenre,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['genres'] });
    }
  });
};

export const useBulkDeleteGenres = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteGenres,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['genres'] });
    }
  });
};

// Subscription Plans API
export const getSubscriptionPlans = async (options?: { page?: number; limit?: number }) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  return api(`/subscription-plans?${params.toString()}`);
};

export const getSubscriptionPlanById = async (id: string) => {
  return api(`/subscription-plans/${id}`);
};

export const createSubscriptionPlan = async (data: any) => {
  return api('/subscription-plans', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateSubscriptionPlan = async (id: string, data: any) => {
  return api(`/subscription-plans/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

// Media Library API
export const getMediaFolders = async (parentFolder?: string) => {
  const query = parentFolder ? `?parentFolder=${parentFolder}` : '';
  return api(`/media/folders${query}`);
};

export const createMediaFolder = async (name: string, parentFolder?: string) => {
  return api('/media/folders', {
    method: 'POST',
    body: JSON.stringify({ name, parentFolder }),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const deleteMediaFolder = async (folderId: string) => {
  return api(`/media/folders/${folderId}`, { method: 'DELETE' });
};

export const getMediaFilesByFolder = async (folderId: string) => {
  return api(`/media/folders/${folderId}/files`);
};

export const uploadMediaFiles = async (
  folderId: string,
  files: File[],
  source?: string,
  onUploadProgress?: (progress: { loaded: number; total: number; percent: number }) => void
) => {
  // Compress movie covers / images client-side first (same look, less bytes → faster upload)
  const { compressImagesForUpload, formatBytes } = await import('./compressImage');
  const { files: optimizedFiles, results: compressResults } = await compressImagesForUpload(files, source);
  const saved = compressResults
    .filter((r) => !r.skipped)
    .reduce((sum, r) => sum + (r.originalSize - r.compressedSize), 0);
  if (saved > 0) {
    console.info(
      `[upload] Compressed images, saved ${formatBytes(saved)} before transfer`,
      compressResults.filter((r) => !r.skipped).map((r) => ({
        from: formatBytes(r.originalSize),
        to: formatBytes(r.compressedSize),
      }))
    );
  }

  const inferContentType = (f: File) => {
    if (f.type) return f.type;
    const n = f.name.toLowerCase();
    if (n.endsWith('.mp4')) return 'video/mp4';
    if (n.endsWith('.webm')) return 'video/webm';
    if (n.endsWith('.mov')) return 'video/quicktime';
    if (n.endsWith('.mkv')) return 'video/x-matroska';
    if (n.endsWith('.m4v')) return 'video/x-m4v';
    if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
    if (n.endsWith('.png')) return 'image/png';
    if (n.endsWith('.webp')) return 'image/webp';
    return 'application/octet-stream';
  };

  const DIRECT_S3_THRESHOLD = 2 * 1024 * 1024; // 2MB
  const uploaded: any[] = [];
  const totalBytes = optimizedFiles.reduce((s, f) => s + f.size, 0) || 1;
  let completedBytes = 0;

  const reportOverall = (fileLoaded: number, fileTotal: number) => {
    const loaded = completedBytes + fileLoaded;
    const percent = Math.min(100, Math.round((loaded / totalBytes) * 100));
    onUploadProgress?.({ loaded, total: totalBytes, percent });
  };

  const uploadOneDirectS3 = async (file: File) => {
    const contentType = inferContentType(file);
    const presign = await api('/media/presign', {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        contentType,
        folderId,
        fileSize: file.size,
        source: source || 'media-library',
      }),
    });
    const data = presign?.data;
    if (!data?.uploadUrl) throw new Error('Presign failed — no upload URL');

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', data.uploadUrl);
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.timeout = 0;
      xhr.upload.addEventListener('progress', (event) => {
        if (!event.lengthComputable) return;
        reportOverall(event.loaded, event.total);
      });
      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else
          reject(
            new Error(
              `S3 upload failed (${xhr.status}): ${String(xhr.responseText || '').slice(0, 160) || 'check bucket CORS for PUT from https://ashqe.app'}`
            )
          );
      });
      xhr.addEventListener('error', () =>
        reject(
          new Error(
            'S3 network/CORS error. Ensure bucket CORS allows PUT from https://ashqe.app with Content-Type header.'
          )
        )
      );
      xhr.addEventListener('abort', () => reject(new Error('S3 upload aborted')));
      xhr.send(file);
    });

    const confirmed = await api('/media/confirm-s3', {
      method: 'POST',
      body: JSON.stringify({
        key: data.key,
        publicUrl: data.publicUrl,
        folderId: data.folderId || folderId,
        fileName: data.fileName,
        originalName: data.originalName || file.name,
        contentType,
        fileSize: file.size,
        source: source || 'media-library',
      }),
    });
    completedBytes += file.size;
    reportOverall(0, 0);
    return confirmed?.data || confirmed;
  };

  // Prefer direct S3 for every file above threshold (one-by-one)
  const smallFiles: File[] = [];
  for (const file of optimizedFiles) {
    if (file.size >= DIRECT_S3_THRESHOLD) {
      try {
        uploaded.push(await uploadOneDirectS3(file));
      } catch (err: any) {
        if (file.size >= 20 * 1024 * 1024) {
          throw new Error(
            err?.message ||
              'Direct S3 upload failed for this large file. Check S3 bucket CORS allows PUT from https://ashqe.app, then retry.'
          );
        }
        console.warn('Direct S3 upload failed, queueing for multipart:', err);
        smallFiles.push(file);
      }
    } else {
      smallFiles.push(file);
    }
  }

  if (smallFiles.length > 0) {
    const formData = new FormData();
    formData.append('source', source || 'media-library');
    smallFiles.forEach((f) => formData.append('file', f));
    const result = await api(`/media/folders/${folderId}/files`, {
      method: 'POST',
      body: formData,
      onUploadProgress: onUploadProgress
        ? (p) => {
            const loaded = completedBytes + p.loaded;
            const percent = Math.min(100, Math.round((loaded / totalBytes) * 100));
            onUploadProgress({ loaded, total: totalBytes, percent });
          }
        : undefined,
    });
    const batch = result?.data || [];
    uploaded.push(...(Array.isArray(batch) ? batch : [batch]));
  }

  onUploadProgress?.({ loaded: totalBytes, total: totalBytes, percent: 100 });
  return {
    success: true,
    data: uploaded,
    compression: {
      savedBytes: saved,
      results: compressResults.map((r) => ({
        skipped: r.skipped,
        originalSize: r.originalSize,
        compressedSize: r.compressedSize,
      })),
    },
  };
};

export const deleteMediaFile = async (fileId: string) => {
  return api(`/media/files/${fileId}`, { method: 'DELETE' });
};

export const getAllMediaFiles = async (options?: {
  page?: number;
  limit?: number;
  source?: string;
  fileType?: string;
  search?: string;
}) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.source) params.set('source', options.source);
  if (options?.fileType) params.set('fileType', options.fileType);
  if (options?.search) params.set('search', options.search);
  return api(`/media/files/all?${params.toString()}`);
};

// Sections API
export const getSections = async (params?: { contentType?: string; activeOnly?: boolean; platform?: string }) => {
  const query = new URLSearchParams();
  if (params?.contentType) query.append('contentType', params.contentType);
  if (params?.activeOnly) query.append('activeOnly', 'true');
  if (params?.platform) query.append('platform', params.platform);
  return api(`/sections?${query.toString()}`);
};

export const getSectionById = async (id: string) => {
  return api(`/sections/${id}`);
};

export const createSection = async (data: any) => {
  return api('/sections', {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const updateSection = async (id: string, data: any) => {
  return api(`/sections/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const deleteSection = async (id: string) => {
  return api(`/sections/${id}`, { method: 'DELETE' });
};

export const reorderSections = async (updates: { id: string, position: number }[]) => {
  return api('/sections/reorder', {
    method: 'PUT',
    body: JSON.stringify({ updates }),
    headers: { 'Content-Type': 'application/json' },
  });
};

// Sections Hooks
export const useGetSections = (params?: { contentType?: string; activeOnly?: boolean; platform?: string }) => {
  return useQuery({
    queryKey: ['sections', params],
    queryFn: () => getSections(params),
  });
};

export const useGetSection = (id: string) => {
  return useQuery({
    queryKey: ['sections', id],
    queryFn: () => getSectionById(id),
    enabled: !!id,
  });
};

export const useCreateSection = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createSection,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sections'] });
    },
  });
};

export const useUpdateSection = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; data: any }>({
    mutationFn: ({ id, data }) => updateSection(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sections'] });
    },
  });
};

export const useDeleteSection = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: deleteSection,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sections'] });
    },
  });
};

export const useReorderSections = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string, position: number }[]>({
    mutationFn: reorderSections,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sections'] });
    },
  });
};

// App Settings API
export const getAppSettings = async () => {
  return api('/app-settings');
};

export const getHomeTabsConfig = async () => {
  return api('/app-settings/home-tabs');
};

export const updateHomeTabsConfig = async (tabs: { id: string; name: string }[]) => {
  return api('/app-settings/home-tabs', {
    method: 'PUT',
    body: JSON.stringify({ tabs }),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const useGetHomeTabsConfig = () => {
  return useQuery({
    queryKey: ['homeTabsConfig'],
    queryFn: getHomeTabsConfig,
  });
};

export const useUpdateHomeTabsConfig = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateHomeTabsConfig,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['homeTabsConfig'] });
    },
  });
};


export const updateAppSettings = async (settings: any[]) => {
  return api('/app-settings', {
    method: 'PUT',
    body: JSON.stringify({ settings }),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const addAppSetting = async (name: string, type: 'simple' | 'select') => {
  return api('/app-settings', {
    method: 'POST',
    body: JSON.stringify({ name, type }),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const deleteAppSetting = async (id: string) => {
  return api(`/app-settings/${id}`, { method: 'DELETE' });
};

export const editAppSetting = async (id: string, updates: { name?: string; type?: 'simple' | 'select' }) => {
  return api(`/app-settings/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
    headers: { 'Content-Type': 'application/json' },
  });
};

// App Settings Hooks
export const useGetAppSettings = () => {
  return useQuery({
    queryKey: ['app-settings'],
    queryFn: () => getAppSettings(),
  });
};

export const useUpdateAppSettings = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: any[]) => updateAppSettings(settings),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    },
  });
};

export const useAddAppSetting = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, type }: { name: string; type: 'simple' | 'select' }) =>
      addAppSetting(name, type),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    },
  });
};

export const useDeleteAppSetting = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAppSetting(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    },
  });
};

export const useEditAppSetting = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: { name?: string; type?: 'simple' | 'select' } }) =>
      editAppSetting(id, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    },
  });
};

// Media Library Hooks
export const useGetMediaFolders = (parentFolder?: string) => {
  return useQuery({
    queryKey: ['media-folders', parentFolder],
    queryFn: () => getMediaFolders(parentFolder),
  });
};

export const useCreateMediaFolder = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { name: string; parentFolder?: string }>({
    mutationFn: ({ name, parentFolder }) => createMediaFolder(name, parentFolder),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['media-folders', variables.parentFolder] });
    },
  });
};

export const useDeleteMediaFolder = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: (folderId) => deleteMediaFolder(folderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['media-folders'] });
    },
  });
};

export const useGetMediaFilesByFolder = (folderId?: string) => {
  return useQuery({
    queryKey: ['media-files', folderId],
    queryFn: () => folderId ? getMediaFilesByFolder(folderId) : Promise.resolve(),
    enabled: !!folderId,
    refetchInterval: (query) => {
      const files = (query.state.data as any)?.data || [];
      const processing = Array.isArray(files) && files.some((f: any) => {
        const isVid = (f.fileType || '').startsWith('video') || /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(f.name || '');
        return isVid && f.hlsStatus === 'processing';
      });
      return processing ? 4000 : false;
    },
  });
};

export const useUploadMediaFiles = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { folderId: string; files: File[]; source?: string }>({
    mutationFn: ({ folderId, files, source }) => uploadMediaFiles(folderId, files, source),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['media-files', variables.folderId] });
      queryClient.invalidateQueries({ queryKey: ['all-media-files'] });
    },
  });
};

export const useDeleteMediaFile = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: (fileId) => deleteMediaFile(fileId),
    onSuccess: (_, __, context) => {
      queryClient.invalidateQueries({ queryKey: ['media-files'] });
      queryClient.invalidateQueries({ queryKey: ['all-media-files'] });
    },
  });
};

export const useGetAllMediaFiles = (options?: {
  page?: number;
  limit?: number;
  source?: string;
  fileType?: string;
  search?: string;
  pollHls?: boolean;
  enabled?: boolean;
}) => {
  return useQuery({
    queryKey: ['all-media-files', options],
    queryFn: () => getAllMediaFiles(options),
    enabled: options?.enabled !== false,
    refetchInterval: (query) => {
      if (!options?.pollHls || options?.enabled === false) return false;
      const files = (query.state.data as any)?.data || [];
      const processing = Array.isArray(files) && files.some((f: any) => {
        const isVid = (f.fileType || '').startsWith('video') || /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(f.name || '');
        return isVid && f.hlsStatus === 'processing';
      });
      return processing ? 5000 : false;
    },
  });
};

export const getMediaFileById = async (id: string) => {
  return api(`/media/files/${id}`, { useAdminToken: true });
};

export const reprocessMediaHls = async (id: string) => {
  return api(`/media/files/${id}/reprocess-hls`, { method: 'POST', useAdminToken: true });
};

export const useGetMediaFileById = (id: string, enabled = true) => {
  return useQuery({
    queryKey: ['media-file', id],
    queryFn: () => getMediaFileById(id),
    enabled: !!id && enabled,
    refetchInterval: (query) => {
      const status = (query.state.data as any)?.data?.hlsStatus;
      if (status === 'processing' || status === 'pending') return 3000;
      return false;
    },
  });
};

export const useReprocessMediaHls = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => reprocessMediaHls(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['all-media-files'] });
      queryClient.invalidateQueries({ queryKey: ['media-files'] });
    },
  });
};

export const deleteSubscriptionPlan = async (id: string) => {
  return api(`/subscription-plans/${id}`, { method: 'DELETE' });
};

export const bulkDeleteSubscriptionPlans = async (ids: string[]) => {
  return api('/subscription-plans/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetSubscriptionPlans = (options?: { page?: number; limit?: number; enabled?: boolean }) => {
  const { enabled = true, ...query } = options || {};
  return useQuery({
    queryKey: ['subscriptionPlans', query],
    queryFn: () => getSubscriptionPlans(query),
    enabled,
  });
};

export const useGetSubscriptionPlanById = (id: string) => {
  return useQuery({
    queryKey: ['subscriptionPlan', id],
    queryFn: () => getSubscriptionPlanById(id),
    enabled: !!id
  });
};

// Public web endpoint — no admin auth required, returns only active plans
export const useGetWebSubscriptionPlans = () => {
  return useQuery({
    queryKey: ['webSubscriptionPlans'],
    queryFn: () => api('/web/subscription-plans'),
    staleTime: 5 * 60 * 1000,
  });
};

export const useCreateSubscriptionPlan = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createSubscriptionPlan,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptionPlans'] });
    }
  });
};

export const useUpdateSubscriptionPlan = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateSubscriptionPlan(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptionPlans'] });
    }
  });
};

export const useDeleteSubscriptionPlan = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteSubscriptionPlan,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptionPlans'] });
    }
  });
};

// Movies API
export const getMovies = async (options?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  genre?: string;
  category?: string;
  language?: string;
  featured?: string;
  trending?: string;
  year?: string;
}) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.search) params.append('search', options.search);
  if (options?.status) params.append('status', options.status);
  if (options?.genre) params.append('genre', options.genre);
  if (options?.category) params.append('category', options.category);
  if (options?.language) params.append('language', options.language);
  if (options?.featured) params.append('featured', options.featured);
  if (options?.trending) params.append('trending', options.trending);
  if (options?.year) params.append('year', options.year);

  return api(`/movies?${params.toString()}`);
};

export const getMovieById = async (id: string) => {
  return api(`/movies/${id}`);
};

export const createMovie = async (data: any) => {
  return api('/movies', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateMovie = async (id: string, data: any) => {
  return api(`/movies/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const deleteMovie = async (id: string) => {
  return api(`/movies/${id}`, { method: 'DELETE' });
};

export const updateMovieStatus = async (id: string, data: { status: string; rejectionReason?: string }) => {
  return api(`/movies/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
};

export const toggleMovieFeatured = async (id: string) => {
  return api(`/movies/${id}/featured`, { method: 'PATCH' });
};

export const toggleMovieTrending = async (id: string) => {
  return api(`/movies/${id}/trending`, { method: 'PATCH' });
};

export const getMovieProcessingStatus = async (id: string) => {
  return api(`/movies/${id}/processing-status`);
};

/**
 * Poll movie HLS processing status every 5 seconds.
 * Polling stops automatically once status is 'ready' or 'failed'.
 */
export const useMovieProcessingStatus = (id: string, enabled = true) => {
  return useQuery({
    queryKey: ['movie-processing-status', id],
    queryFn: () => getMovieProcessingStatus(id),
    enabled: !!id && enabled,
    refetchInterval: (data: any) => {
      const status = data?.data?.processingStatus;
      if (status === 'ready' || status === 'failed') return false;
      return 5000; // poll every 5 seconds while processing
    },
    refetchIntervalInBackground: false,
  });
};

export const useGetMovies = (options?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  genre?: string;
  category?: string;
  language?: string;
  featured?: string;
  trending?: string;
  year?: string;
}) => {
  return useQuery({
    queryKey: ['movies', options],
    queryFn: () => getMovies(options),
  });
};

export const useGetMovieById = (id: string) => {
  return useQuery({
    queryKey: ['movie', id],
    queryFn: () => getMovieById(id),
    enabled: !!id,
  });
};

export const useCreateMovie = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createMovie,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const useUpdateMovie = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; data: any }>({
    mutationFn: ({ id, data }) => updateMovie(id, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
      queryClient.invalidateQueries({ queryKey: ['movie', variables.id] });
    },
  });
};

export const useDeleteMovie = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: deleteMovie,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const useUpdateMovieStatus = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; data: { status: string; rejectionReason?: string } }>({
    mutationFn: ({ id, data }) => updateMovieStatus(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const useToggleMovieFeatured = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: toggleMovieFeatured,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const getPendingApprovals = async (options?: { page?: number; limit?: number; type?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.type) params.append('type', options.type);
  return api(`/movies/pending-approvals?${params.toString()}`);
};

export const useGetPendingApprovals = (options?: { page?: number; limit?: number; type?: string }) => {
  return useQuery({
    queryKey: ['pending-approvals', options],
    queryFn: () => getPendingApprovals(options),
  });
};

export const approveMovie = async (id: string) => {
  return api(`/movies/item/${id}/approve`, { method: 'POST' });
};

export const rejectMovie = async (id: string, reason: string) => {
  return api(`/movies/item/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
};

export const useApproveMovie = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: approveMovie,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const useRejectMovie = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; reason: string }>({
    mutationFn: ({ id, reason }) => rejectMovie(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const submitMovieForReview = async (id: string) => {
  return api(`/movies/item/${id}/submit-review`, {
    method: 'POST',
    body: JSON.stringify({ copyrightAttested: true }),
  });
};

export const useSubmitMovieReview = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: submitMovieForReview,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
      queryClient.invalidateQueries({ queryKey: ['movie'] });
      queryClient.invalidateQueries({ queryKey: ['creator-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
    },
  });
};

export const useToggleMovieTrending = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: toggleMovieTrending,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['movies'] });
    },
  });
};

export const setupAdmin = async (data: { setupKey: string; email: string; password: string; name?: string }) => {
  return api('/auth/setup-admin', { method: 'POST', body: JSON.stringify(data) });
};

// Profile and Password API
export const updateProfile = async (data: { name?: string; email?: string; avatar?: string }) => {
  return api('/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
};

export const updatePassword = async (data: { currentPassword: string; newPassword: string }) => {
  return api('/auth/password', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
};

// Admin Users API
export const getAdminUsers = async (options?: { page?: number; limit?: number; search?: string; role?: string; status?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.search) params.append('search', options.search);
  if (options?.role) params.append('role', options.role);
  if (options?.status) params.append('status', options.status);
  return api(`/api/admin-users?${params.toString()}`);
};

export const getAdminUserById = async (id: string) => {
  return api(`/api/admin-users/${id}`);
};

export const createAdminUser = async (data: any) => {
  return api('/api/admin-users', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateAdminUser = async (id: string, data: any) => {
  return api(`/api/admin-users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const deleteAdminUser = async (id: string) => {
  return api(`/api/admin-users/${id}`, { method: 'DELETE' });
};

export const resetAdminUserPassword = async (id: string) => {
  return api(`/api/admin-users/${id}/reset-password`, { method: 'POST' });
};

export const toggleAdminUserStatus = async (id: string) => {
  return api(`/api/admin-users/${id}/toggle-status`, { method: 'PATCH' });
};

export const updateAdminProfile = async (data: { email?: string; currentPassword?: string; newPassword?: string }) => {
  return api('/api/admin-users/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const useGetAdminUsers = (options?: { page?: number; limit?: number; search?: string; role?: string; status?: string }) => {
  return useQuery({
    queryKey: ['admin-users', options],
    queryFn: () => getAdminUsers(options),
  });
};

export const useCreateAdminUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createAdminUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
};

export const useUpdateAdminUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; data: any }>({
    mutationFn: ({ id, data }) => updateAdminUser(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
};

export const useDeleteAdminUser = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: deleteAdminUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
};

export const useResetAdminUserPassword = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: resetAdminUserPassword,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
};

export const useToggleAdminUserStatus = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: toggleAdminUserStatus,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
};

export const useUpdateProfile = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { name?: string; email?: string; avatar?: string }>({
    mutationFn: updateProfile,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['auth/me'] });
      queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
};

export const useUpdatePassword = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { currentPassword: string; newPassword: string }>({
    mutationFn: updatePassword,
    onSuccess: () => {
      writeMustChangePasswordFlag(false);
      queryClient.setQueryData(["me"], (old: any) => (old ? { ...old, mustChangePassword: false } : old));
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
};

export const useBulkDeleteSubscriptionPlans = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteSubscriptionPlans,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptionPlans'] });
    }
  });
};

// Plan Limits API
export const getPlanLimits = async (options?: { page?: number; limit?: number; planId?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.planId) params.append('planId', options.planId);
  return api(`/plan-limits?${params.toString()}`);
};

export const getPlanLimitById = async (id: string) => {
  return api(`/plan-limits/${id}`);
};

export const createPlanLimit = async (data: any) => {
  return api('/plan-limits', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updatePlanLimit = async (id: string, data: any) => {
  return api(`/plan-limits/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const deletePlanLimit = async (id: string) => {
  return api(`/plan-limits/${id}`, { method: 'DELETE' });
};

export const bulkDeletePlanLimits = async (ids: string[]) => {
  return api('/plan-limits/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetPlanLimits = (options?: { page?: number; limit?: number; planId?: string }) => {
  return useQuery({
    queryKey: ['planLimits', options],
    queryFn: () => getPlanLimits(options)
  });
};

export const useGetPlanLimitById = (id: string) => {
  return useQuery({
    queryKey: ['planLimit', id],
    queryFn: () => getPlanLimitById(id),
    enabled: !!id
  });
};

export const useCreatePlanLimit = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createPlanLimit,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['planLimits'] });
    }
  });
};

export const useUpdatePlanLimit = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updatePlanLimit(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['planLimits'] });
    }
  });
};

export const useDeletePlanLimit = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deletePlanLimit,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['planLimits'] });
    }
  });
};

export const useBulkDeletePlanLimits = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeletePlanLimits,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['planLimits'] });
    }
  });
};

// FAQ API
export const getFAQs = async (options?: { page?: number; limit?: number; admin?: boolean }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.admin) params.set('admin', 'true');
  return api(`/faqs?${params.toString()}`);
};

export const getPublicFAQs = async (options?: { page?: number; limit?: number }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  return api(`/faqs/public?${params.toString()}`);
};

export const useGetPublicFAQs = (options?: { page?: number; limit?: number }) => {
  return useQuery({
    queryKey: ['public-faqs', options],
    queryFn: () => getPublicFAQs(options)
  });
};

export const getFAQById = async (id: string) => {
  return api(`/faqs/item/${id}`);
};

export const createFAQ = async (data: { question: string; answer: string; status?: boolean }) => {
  return api('/faqs', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateFAQ = async (id: string, data: { question?: string; answer?: string; status?: boolean }) => {
  return api(`/faqs/item/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const deleteFAQ = async (id: string) => {
  return api(`/faqs/item/${id}`, { method: 'DELETE' });
};

export const bulkDeleteFAQs = async (ids: string[]) => {
  return api('/faqs/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetFAQs = (options?: { page?: number; limit?: number; admin?: boolean }) => {
  return useQuery({
    queryKey: ['faqs', options],
    queryFn: () => getFAQs(options)
  });
};

export const useGetFAQById = (id: string) => {
  return useQuery({
    queryKey: ['faq', id],
    queryFn: () => getFAQById(id),
    enabled: !!id
  });
};

export const useCreateFAQ = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createFAQ,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faqs'] });
    }
  });
};

export const useUpdateFAQ = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateFAQ(id, data),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['faqs'] });
      queryClient.invalidateQueries({ queryKey: ['faq', variables.id] });
    },
  });
};

export const useDeleteFAQ = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteFAQ,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faqs'] });
    }
  });
};

export const useBulkDeleteFAQs = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteFAQs,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faqs'] });
    }
  });
};

// Actors API
export const getActors = async (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.admin) params.set('admin', 'true');
  if (options?.search) params.set('search', options.search);
  return api(`/actors?${params.toString()}`);
};

export const getActorById = async (id: string) => {
  return api(`/actors/item/${id}`);
};

export const createActor = async (formData: FormData) => {
  return api('/actors', {
    method: 'POST',
    body: formData,
  });
};

export const updateActor = async (id: string, formData: FormData) => {
  return api(`/actors/item/${id}`, {
    method: 'PUT',
    body: formData,
  });
};

export const deleteActor = async (id: string) => {
  return api(`/actors/item/${id}`, { method: 'DELETE' });
};

export const bulkDeleteActors = async (ids: string[]) => {
  return api('/actors/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetActors = (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  return useQuery({
    queryKey: ['actors', options],
    queryFn: () => getActors(options)
  });
};

export const useGetActorById = (id: string) => {
  return useQuery({
    queryKey: ['actor', id],
    queryFn: () => getActorById(id),
    enabled: !!id
  });
};

export const useCreateActor = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createActor,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['actors'] });
    }
  });
};

export const useUpdateActor = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, formData }: any) => updateActor(id, formData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['actors'] });
    }
  });
};

export const useDeleteActor = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteActor,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['actors'] });
    }
  });
};

export const useBulkDeleteActors = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteActors,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['actors'] });
    }
  });
};

// Directors API
export const getDirectors = async (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.admin) params.set('admin', 'true');
  if (options?.search) params.set('search', options.search);
  return api(`/directors?${params.toString()}`);
};

export const getDirectorById = async (id: string) => {
  return api(`/directors/item/${id}`);
};

export const createDirector = async (formData: FormData) => {
  return api('/directors', {
    method: 'POST',
    body: formData,
  });
};

export const updateDirector = async (id: string, formData: FormData) => {
  return api(`/directors/item/${id}`, {
    method: 'PUT',
    body: formData,
  });
};

export const deleteDirector = async (id: string) => {
  return api(`/directors/item/${id}`, { method: 'DELETE' });
};

export const bulkDeleteDirectors = async (ids: string[]) => {
  return api('/directors/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetDirectors = (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  return useQuery({
    queryKey: ['directors', options],
    queryFn: () => getDirectors(options)
  });
};

export const useGetDirectorById = (id: string) => {
  return useQuery({
    queryKey: ['director', id],
    queryFn: () => getDirectorById(id),
    enabled: !!id
  });
};

export const useCreateDirector = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createDirector,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['directors'] });
    }
  });
};

export const useUpdateDirector = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, formData }: any) => updateDirector(id, formData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['directors'] });
    }
  });
};

export const useDeleteDirector = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteDirector,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['directors'] });
    }
  });
};

export const useBulkDeleteDirectors = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteDirectors,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['directors'] });
    }
  });
};

// Notification Logs API
export const getNotificationLogs = async (options?: { page?: number; limit?: number; type?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.type && options.type !== 'all') params.set('type', options.type);
  return api(`/notification-logs?${params.toString()}`);
};

export const getNotificationLogById = async (id: string) => {
  return api(`/notification-logs/item/${id}`);
};

export const createNotificationLog = async (data: any) => {
  return api('/notification-logs', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const deleteNotificationLog = async (id: string) => {
  return api(`/notification-logs/item/${id}`, { method: 'DELETE' });
};

export const bulkDeleteNotificationLogs = async (ids: string[]) => {
  return api('/notification-logs/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetNotificationLogs = (options?: { page?: number; limit?: number; type?: string }) => {
  return useQuery({
    queryKey: ['notification-logs', options],
    queryFn: () => getNotificationLogs(options)
  });
};

export const useGetNotificationLogById = (id: string) => {
  return useQuery({
    queryKey: ['notification-log', id],
    queryFn: () => getNotificationLogById(id),
    enabled: !!id
  });
};

export const useCreateNotificationLog = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createNotificationLog,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notification-logs'] });
    }
  });
};

export const useDeleteNotificationLog = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteNotificationLog,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notification-logs'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    }
  });
};

export const useBulkDeleteNotificationLogs = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteNotificationLogs,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notification-logs'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    }
  });
};

// Subscriptions API
export const getSubscriptions = async (options?: { 
  page?: number; 
  limit?: number;
  plan?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.plan && options.plan !== 'All Plans') params.set('plan', options.plan);
  if (options?.dateFrom) params.set('dateFrom', options.dateFrom);
  if (options?.dateTo) params.set('dateTo', options.dateTo);
  if (options?.search) params.set('search', options.search);
  return api(`/subscriptions?${params.toString()}`);
};

export const getSubscriptionById = async (id: string) => {
  return api(`/subscriptions/${id}`);
};

export const createSubscription = async (data: any) => {
  return api('/subscriptions', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateSubscription = async (id: string, data: any) => {
  return api(`/subscriptions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const deleteSubscription = async (id: string) => {
  return api(`/subscriptions/${id}`, { method: 'DELETE' });
};

export const bulkDeleteSubscriptions = async (ids: string[]) => {
  return api('/subscriptions/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
};

export const useGetSubscriptions = (options?: any) => {
  return useQuery({
    queryKey: ['subscriptions', options],
    queryFn: () => getSubscriptions(options)
  });
};

export const useGetSubscriptionById = (id: string) => {
  return useQuery({
    queryKey: ['subscription', id],
    queryFn: () => getSubscriptionById(id),
    enabled: !!id
  });
};

export const useCreateSubscription = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createSubscription,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    }
  });
};

export const useUpdateSubscription = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateSubscription(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    }
  });
};

export const useDeleteSubscription = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: deleteSubscription,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    }
  });
};

export const useBulkDeleteSubscriptions = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteSubscriptions,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    }
  });
};

// Dashboard API
type DashboardDateOptions = { period?: string; startDate?: string; endDate?: string };

const buildDashboardParams = (options?: DashboardDateOptions) => {
  const params = new URLSearchParams();
  if (options?.period) params.set("period", options.period);
  if (options?.startDate) params.set("startDate", options.startDate);
  if (options?.endDate) params.set("endDate", options.endDate);
  return params.toString();
};

export const getDashboardStats = async (options?: DashboardDateOptions) => {
  const q = buildDashboardParams(options);
  const response = await api(`/dashboard/stats${q ? `?${q}` : ""}`);
  return response.data;
};

export const getRevenueData = async (options?: DashboardDateOptions) => {
  const response = await api(`/dashboard/revenue?${buildDashboardParams(options)}`);
  return response.data;
};

export const getNewSubscribersData = async (options?: DashboardDateOptions) => {
  const response = await api(`/dashboard/new-subscribers?${buildDashboardParams(options)}`);
  return response.data;
};

export const getMostWatchedData = async (options?: DashboardDateOptions) => {
  const response = await api(`/dashboard/most-watched?${buildDashboardParams(options)}`);
  return response.data;
};

export const getTopGenresData = async () => {
  const response = await api("/dashboard/top-genres");
  return response.data;
};

export const getReviews = async () => {
  const response = await api("/dashboard/reviews");
  return response.data;
};

export const getTransactions = async () => {
  const response = await api("/dashboard/transactions");
  return response.data;
};

// Dashboard Hooks
export const useGetDashboardStats = (options?: DashboardDateOptions) => {
  return useQuery({
    queryKey: ["dashboard-stats", options],
    queryFn: () => getDashboardStats(options),
  });
};

export const useGetRevenueData = (options?: DashboardDateOptions) => {
  return useQuery({
    queryKey: ["revenue-data", options],
    queryFn: () => getRevenueData(options),
  });
};

export const useGetNewSubscribersData = (options?: DashboardDateOptions) => {
  return useQuery({
    queryKey: ["new-subscribers-data", options],
    queryFn: () => getNewSubscribersData(options),
  });
};

export const useGetMostWatchedData = (options?: DashboardDateOptions) => {
  return useQuery({
    queryKey: ["most-watched-data", options],
    queryFn: () => getMostWatchedData(options),
  });
};

export const useGetTopGenresData = () => {
  return useQuery({
    queryKey: ["top-genres-data"],
    queryFn: getTopGenresData,
  });
};

export const useGetReviews = () => {
  return useQuery({
    queryKey: ["reviews-data"],
    queryFn: getReviews,
  });
};

// Admin Reviews API
export const getAdminReviewsList = async (options?: { page?: number; limit?: number; status?: string; contentId?: string; userId?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set("page", options.page.toString());
  if (options?.limit) params.set("limit", options.limit.toString());
  if (options?.status) params.set("status", options.status);
  if (options?.contentId) params.set("contentId", options.contentId);
  if (options?.userId) params.set("userId", options.userId);
  return api(`/admin/reviews?${params.toString()}`);
};

export const updateAdminReviewStatus = async (id: string, status: 'published' | 'hidden') => {
  return api(`/admin/reviews/${id}/status`, {
    method: "PUT",
    body: JSON.stringify({ status }),
    headers: { "Content-Type": "application/json" },
  });
};

export const deleteAdminReview = async (id: string) => {
  return api(`/admin/reviews/${id}`, {
    method: "DELETE",
  });
};

export const useGetAdminReviewsList = (options?: { page?: number; limit?: number; status?: string; contentId?: string; userId?: string }) => {
  return useQuery({
    queryKey: ["admin-reviews", options],
    queryFn: () => getAdminReviewsList(options),
  });
};

// --- App Reviews API ---
export const getAppReviews = async (page = 1, limit = 10) => {
  return api(`/app/reviews?page=${page}&limit=${limit}`);
};

export const createAppReview = async (payload: { rating: number; comment: string }) => {
  return api(`/app/reviews`, {
    method: "POST",
    body: JSON.stringify(payload),
    headers: { "Content-Type": "application/json" },
  });
};

export const deleteAppReview = async (id: string) => {
  return api(`/app/reviews/${id}`, {
    method: "DELETE",
  });
};

export const useGetAppReviews = (page = 1) => {
  return useQuery({
    queryKey: ["app-reviews", page],
    queryFn: () => getAppReviews(page),
  });
};

export const useGetTransactions = () => {
  return useQuery({
    queryKey: ["transactions-data"],
    queryFn: getTransactions,
  });
};

export const loginClient = async (data: { email: string; password: string }) => { return api('/app/auth/login', { method: 'POST', body: JSON.stringify(data) }); };
export const registerClient = async (data: { email: string; password: string; name: string; phone?: string; referralCode?: string }) => { return api('/app/auth/register', { method: 'POST', body: JSON.stringify(data) }); };

export const sendOtpClient = async (mobileNumber: string) => {
  const response = await api('/app/auth/send-otp', {
    method: 'POST',
    body: JSON.stringify({ mobileNumber: String(mobileNumber).replace(/\D/g, '').slice(-10) }),
  });
  const data =
    response?.data && typeof response.data === 'object' && ('verificationId' in response.data || 'success' in response.data)
      ? response.data
      : response;

  if (!data?.success) {
    throw new Error(data?.message || response?.message || 'Failed to send OTP');
  }
  if (!data?.verificationId || /use 1234/i.test(String(data.message || ''))) {
    throw new Error(
      'Message Gateway is not live on the API server (still returning static OTP). ' +
        'On the server run: cd ~/ashqe-api-server && git pull && pm2 restart ashqe-api --update-env'
    );
  }
  return data;
};

export const verifyOtpClient = async (opts: {
  mobileNumber: string;
  otp: string;
  verificationId?: string;
  name?: string;
  deviceId?: string;
  deviceName?: string;
  referralCode?: string;
}) => {
  return api('/app/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({
      mobileNumber: String(opts.mobileNumber).replace(/\D/g, '').slice(-10),
      otp: String(opts.otp).trim(),
      verificationId: opts.verificationId,
      ...(opts.name ? { name: opts.name } : {}),
      ...(opts.deviceId ? { deviceId: opts.deviceId } : {}),
      ...(opts.deviceName ? { deviceName: opts.deviceName } : {}),
      ...(opts.referralCode ? { referralCode: opts.referralCode } : {}),
    }),
  });
};

// Countries API
export const getCountries = async (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.admin) params.set('admin', 'true');
  if (options?.search) params.set('search', options.search);
  return api(`/countries?${params.toString()}`);
};

export const getCountryById = async (id: string) => {
  return api(`/countries/${id}`);
};

export const useGetCountryById = (id: string) => {
  return useQuery({ queryKey: ['country', id], queryFn: () => getCountryById(id), enabled: !!id });
};

export const createCountry = async (data: any) => {
  return api('/countries', { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
};

export const updateCountry = async (id: string, data: any) => {
  return api(`/countries/${id}`, { method: 'PUT', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
};

export const deleteCountry = async (id: string) => {
  return api(`/countries/${id}`, { method: 'DELETE' });
};

export const useGetCountries = (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  return useQuery({ queryKey: ['countries', options], queryFn: () => getCountries(options) });
};

export const useCreateCountry = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (data: any) => createCountry(data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['countries'] }); }
  });
};

export const useUpdateCountry = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateCountry(id, data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['countries'] }); }
  });
};

export const useDeleteCountry = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (id: string) => deleteCountry(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['countries'] }); }
  });
};

// Crews API
export const getCrews = async (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.admin) params.set('admin', 'true');
  if (options?.search) params.set('search', options.search);
  return api(`/crews?${params.toString()}`);
};

export const getCrewById = async (id: string) => {
  return api(`/crews/${id}`);
};

export const useGetCrewById = (id: string) => {
  return useQuery({ queryKey: ['crew', id], queryFn: () => getCrewById(id), enabled: !!id });
};

export const createCrew = async (data: any) => {
  return api('/crews', { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
};

export const updateCrew = async (id: string, data: any) => {
  return api(`/crews/${id}`, { method: 'PUT', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
};

export const deleteCrew = async (id: string) => {
  return api(`/crews/${id}`, { method: 'DELETE' });
};

export const bulkDeleteCrews = async (ids: string[]) => {
  return api('/crews/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const useGetCrews = (options?: { page?: number; limit?: number; admin?: boolean; search?: string }) => {
  return useQuery({ queryKey: ['crews', options], queryFn: () => getCrews(options) });
};

export const useCreateCrew = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (data: any) => createCrew(data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['crews'] }); }
  });
};

export const useUpdateCrew = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: any) => updateCrew(id, data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['crews'] }); }
  });
};

export const useDeleteCrew = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (id: string) => deleteCrew(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['crews'] }); }
  });
};

export const useBulkDeleteCrews = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string[]>({
    mutationFn: bulkDeleteCrews,
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['crews'] }); }
  });
};

export const useGetAdminNotifications = (enabled = true) => {
  return useQuery({
    queryKey: ["admin-notifications"],
    queryFn: () => api("/admin-notifications"),
    refetchInterval: enabled ? 30000 : false,
    enabled,
  });
};

export const useMarkAdminNotificationsRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api("/admin-notifications/read-all", {
        method: "PATCH",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-notifications"] });
    },
  });
};

// ─── WISHLIST (Public User) ───────────────────────────────────────────────────

export const getWishlist = async (options?: { page?: number; limit?: number }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  const profileId = getActiveProfileId();
  if (profileId) params.set('profileId', profileId);
  return api(`/app/wishlist?${params.toString()}`);
};

export const toggleWishlistItem = async (data: { contentId: string; contentType: 'movie' | 'show' | 'drama' }) => {
  const type = data.contentType === 'movie' ? 'movie' : 'show';
  return api('/app/wishlist', {
    method: 'POST',
    body: JSON.stringify({ contentId: data.contentId, type, profileId: getActiveProfileId() || undefined }),
  });
};

export const useGetWishlist = (options?: { page?: number; limit?: number }) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('appAccessToken') : null;
  return useQuery({
    queryKey: ['wishlist', options, token],
    queryFn: async () => {
      if (!token) return { items: [], pagination: { total: 0, page: 1, limit: 20, totalPages: 0 } };
      const res = await getWishlist(options);
      return res.data;
    },
    retry: false,
    staleTime: 30000,
  });
};

export const useToggleWishlist = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: toggleWishlistItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wishlist'] });
      queryClient.invalidateQueries({ queryKey: ['app-profile'] });
    },
  });
};

// ─── DOWNLOADS (Web — separate from app endpoints) ────────────────────────────

export const getDownloads = async (options?: { page?: number; limit?: number }) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  const profileId = getActiveProfileId();
  if (profileId) params.set('profileId', profileId);
  return api(`/web/downloads?${params.toString()}`);
};

export const requestDownload = async (data: { contentId: string; contentType: 'movie' | 'drama' | 'series'; episodeId?: string }) => {
  return api('/web/download', {
    method: 'POST',
    body: JSON.stringify({ ...data, profileId: getActiveProfileId() || undefined }),
  });
};

export const removeDownload = async (id: string) => {
  return api(`/web/downloads/${id}`, { method: 'DELETE' });
};

export const useGetDownloads = (options?: { page?: number; limit?: number }) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('appAccessToken') : null;
  return useQuery({
    queryKey: ['downloads', options, token],
    queryFn: async () => {
      if (!token) return [];
      const res = await getDownloads(options);
      return res.data;
    },
    retry: false,
    staleTime: 30000,
  });
};

export const useRemoveDownload = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: { id: string; contentId: string; episodeId?: string }) => {
      return removeDownload(id);
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      queryClient.invalidateQueries({ queryKey: ['app-profile'] });
      removeOfflineVideo(variables.contentId, variables.episodeId);
    },
  });
};

export const useRequestDownload = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: requestDownload,
    onSuccess: () => {
      // Pages call cacheDownloadedVideo themselves with progress UI — don't double-fetch
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      queryClient.invalidateQueries({ queryKey: ['app-profile'] });
    },
  });
};

// ─── APP PROFILE (Public User) ───────────────────────────────────────────────

export const getAppProfile = async () => {
  return api('/app/profile');
};

export const useGetAppProfile = () => {
  return useQuery({
    queryKey: ['app-profile'],
    queryFn: async () => {
      const token =
        typeof window !== 'undefined'
          ? localStorage.getItem('appAccessToken') || localStorage.getItem('accessToken')
          : null;
      if (!token) return null;
      const res = await getAppProfile();
      // Support { data: { user } } and { user }
      return res?.data ?? res;
    },
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
  });
};

// Update app user profile (name / email / avatar URL / phone)
export const updateAppProfile = async (data: {
  name?: string;
  email?: string;
  avatar?: string;
  phone?: string;
}) => {
  const res = await api('/app/profile', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  if (!res || res.success === false) {
    throw new Error(res?.message || res?.error || 'Failed to update profile');
  }
  // Persist merged session immediately so the next profile GET uses the right user
  if (res.accessToken) {
    localStorage.setItem('appAccessToken', res.accessToken);
    localStorage.setItem('accessToken', res.accessToken);
  }
  if (res.data) {
    const u = res.data;
    const next = {
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      avatar: u.avatar || null,
      subscriptionPlan: u.subscriptionPlan || 'free',
      subscriptionStatus: u.subscriptionStatus || 'inactive',
      subscriptionExpiry: u.subscriptionExpiry || null,
      subscription: !!u.subscription,
    };
    localStorage.setItem('appUser', JSON.stringify(next));
    localStorage.setItem('user', JSON.stringify(next));
  }
  return res;
};

// Upload avatar image file — returns { avatarUrl }
export const uploadProfileAvatar = async (file: File): Promise<{ avatarUrl: string }> => {
  const formData = new FormData();
  formData.append('avatar', file);
  const res = await api('/app/profile/avatar', {
    method: 'POST',
    body: formData,
  });
  return res.data;
};

// Upload admin profile avatar via server-side multipart upload (local storage)
export const uploadAdminAvatar = async (file: File): Promise<{ avatarUrl: string }> => {
  const formData = new FormData();
  formData.append('avatar', file);
  const res = await api('/auth/profile/avatar', { method: 'POST', body: formData });
  return res.data;
};

// ─── LIKES (Public User) ──────────────────────────────────────────────────────

export const persistAppSessionUser = (partial: Record<string, any>) => {
  try {
    const prev = JSON.parse(localStorage.getItem('appUser') || localStorage.getItem('user') || '{}');
    const next = { ...prev, ...partial };
    localStorage.setItem('appUser', JSON.stringify(next));
    localStorage.setItem('user', JSON.stringify(next));
    window.dispatchEvent(new Event('user-updated'));
    return next;
  } catch {
    return partial;
  }
};

export const syncAppUserFromProfile = async () => {
  try {
    const res = await getAppProfile();
    const profile = res?.data?.user || res?.data?.profile || res?.data;
    if (!profile) return null;
    return persistAppSessionUser({
      id: profile.id || profile._id,
      name: profile.name,
      avatar: profile.avatar || null,
      email: profile.email || null,
      phone: profile.phone || null,
      subscriptionPlan: profile.subscriptionPlan || 'free',
      subscriptionPlanName: profile.subscriptionPlanName || profile.subscriptionPlan || null,
      subscriptionStatus: profile.subscriptionStatus || (profile.subscription ? 'active' : 'inactive'),
      subscriptionExpiry: profile.subscriptionExpiry || null,
      subscription: !!profile.subscription || (profile.subscriptionStatus === 'active' && profile.subscriptionPlan && profile.subscriptionPlan !== 'free'),
      subscriptionPlanId: profile.subscriptionPlanId || null,
    });
  } catch {
    return null;
  }
};

export const toggleLikeItem = async (data: { contentId: string; contentType: 'movie' | 'show' | 'drama' }) => {
  return api(`/like/${data.contentId}`, {
    method: 'POST',
    body: JSON.stringify({ contentType: data.contentType }),
  });
};

export const useToggleLike = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: toggleLikeItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['app-profile'] });
      queryClient.invalidateQueries({ queryKey: ['web-detail'] });
      queryClient.invalidateQueries({ queryKey: ['app-series'] });
    },
  });
};

// ─── VIEWS & SHARES (Public User) ────────────────────────────────────────────

export const recordViewItem = async (data: { contentId: string; contentType: 'movie' | 'show' | 'drama'; episodeId?: string }) => {
  return api(`/views/${data.contentId}`, {
    method: 'POST',
    body: JSON.stringify({ contentType: data.contentType, episodeId: data.episodeId }),
  });
};

export const useRecordView = () => {
  return useMutation({
    mutationFn: recordViewItem,
  });
};

export const recordShareItem = async (data: { contentId: string; contentType: 'movie' | 'show' | 'drama' }) => {
  return api(`/share/${data.contentId}`, {
    method: 'POST',
    body: JSON.stringify({ contentType: data.contentType }),
  });
};

export const useRecordShare = () => {
  return useMutation({
    mutationFn: recordShareItem,
  });
};


// ─── WATCH PROGRESS (Continue Watching) ──────────────────────────────────────

export const saveWatchProgress = async (data: {
  contentId: string;
  episodeId?: string;
  progressSeconds: number;
  durationSeconds: number;
}) => {
  return api("/app/watch/progress", {
    method: "POST",
    body: JSON.stringify({ ...data, profileId: getActiveProfileId() || undefined }),
  });
};

export const useSaveWatchProgress = () => {
  return useMutation({
    mutationFn: saveWatchProgress,
  });
};

export const useGetWatchProgress = (contentId?: string, episodeId?: string) => {
  const token = getAuthToken();
  return useQuery({
    queryKey: ["watch-progress", contentId, episodeId, getActiveProfileId()],
    queryFn: async () => {
      const params = new URLSearchParams({ contentId: contentId! });
      if (episodeId) params.set("episodeId", episodeId);
      const profileId = getActiveProfileId();
      if (profileId) params.set("profileId", profileId);
      const res = await fetch(`${baseUrl}/api/app/watch/progress?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const json = await res.json();
      return json.data as { progressSeconds: number; durationSeconds: number; progressPercent: number } | null;
    },
    enabled: !!contentId && !!token,
    staleTime: 60_000,
  });
};

export const useGetWatchHistory = (options?: { page?: number; limit?: number }) => {
  const token = getAuthToken();
  const profileId = getActiveProfileId();
  return useQuery({
    queryKey: ["watch-history", profileId, options?.page, options?.limit],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (options?.page) params.set("page", String(options.page));
      if (options?.limit) params.set("limit", String(options.limit));
      if (profileId) params.set("profileId", profileId);
      const res = await api(`/app/watch/history?${params}`);
      return res.data;
    },
    enabled: !!token,
  });
};

// ─── OFFLINE CACHE (in-app only — OPFS / Cache API, never system Downloads) ───

const OFFLINE_CACHE_NAME = 'video-offline-cache';
const OFFLINE_META_KEY = 'offline_downloads_meta';
const OFFLINE_OPFS_DIR = 'ashqe-offline';

const offlineFileName = (contentId: string, episodeId?: string) =>
  episodeId ? `episode-${episodeId}.mp4` : `movie-${contentId}.mp4`;

const offlineCacheKey = (contentId: string, episodeId?: string) =>
  episodeId ? `episode-${episodeId}` : `movie-${contentId}`;

async function getOfflineOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OFFLINE_OPFS_DIR, { create: true });
  } catch {
    return null;
  }
}

function saveOfflineMeta(contentId: string, episodeId: string | undefined, url: string, bytes?: number) {
  try {
    const existing = JSON.parse(localStorage.getItem(OFFLINE_META_KEY) || '[]');
    const metaKey = offlineCacheKey(contentId, episodeId);
    const next = existing.filter((m: any) => m.key !== metaKey);
    next.push({
      key: metaKey,
      contentId,
      episodeId,
      url,
      bytes: bytes || 0,
      cachedAt: Date.now(),
      offline: true,
    });
    localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota on meta */
  }
}

/** True if this movie/episode is cached for offline playback inside the app */
export const hasOfflineVideo = async (contentId: string, episodeId?: string): Promise<boolean> => {
  const name = offlineFileName(contentId, episodeId);
  try {
    const dir = await getOfflineOpfsDir();
    if (dir) {
      const handle = await dir.getFileHandle(name);
      const file = await handle.getFile();
      if (file.size > 0) return true;
    }
  } catch {
    /* not in OPFS */
  }
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    return !!(await cache.match(offlineCacheKey(contentId, episodeId)));
  } catch {
    return false;
  }
};

/**
 * Download video into private browser storage (OPFS preferred).
 * Does NOT save to the system Downloads folder — only playable inside Ashqe.
 * Pass trailerUrl to refuse caching the trailer by mistake.
 */
export const cacheDownloadedVideo = async (
  url: string,
  contentId: string,
  episodeId?: string,
  onProgress?: (pct: number) => void,
  opts?: { trailerUrl?: string | null }
): Promise<boolean> => {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || cleanUrl.startsWith('blob:')) return false;
  // HLS playlists cannot be offline-cached as a single file
  if (/\.m3u8(\?|#|$)/i.test(cleanUrl)) {
    console.warn('Offline cache skipped — HLS playlist cannot be stored as one file');
    return false;
  }

  const trailer = String(opts?.trailerUrl || '').trim();
  if (trailer) {
    const norm = (u: string) => u.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
    const a = norm(cleanUrl);
    const b = norm(trailer);
    const aLeaf = a.split('/').pop() || '';
    const bLeaf = b.split('/').pop() || '';
    if (a === b || (aLeaf && bLeaf && aLeaf === bLeaf)) {
      console.warn('Offline cache skipped — URL matches trailer, not full movie');
      return false;
    }
  }
  if (/(\/|^)(trailer|teaser|preview)s?([\/._-]|$)/i.test(cleanUrl) || /[._-](trailer|teaser|preview)(\.|$)/i.test(cleanUrl)) {
    console.warn('Offline cache skipped — URL looks like a trailer');
    return false;
  }

  // Ask browser to keep this origin's storage (helps on mobile)
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* ignore */
  }

  if (await hasOfflineVideo(contentId, episodeId)) {
    onProgress?.(100);
    return true;
  }

  let response: Response;
  try {
    response = await fetch(cleanUrl, { mode: 'cors', credentials: 'omit' });
  } catch (err) {
    console.warn('Offline fetch failed (check S3 CORS for GET from https://ashqe.app):', err);
    return false;
  }
  if (!response.ok || !response.body) {
    console.warn('Offline fetch not ok', response.status);
    return false;
  }

  const contentType = response.headers.get('Content-Type') || 'video/mp4';
  if (/mpegurl|application\/vnd\.apple\.mpegurl/i.test(contentType)) {
    return false;
  }

  const contentLength = Number(response.headers.get('Content-Length') || '0');
  const fileName = offlineFileName(contentId, episodeId);

  // Prefer OPFS — streams to disk, works for large movies without holding RAM
  try {
    const dir = await getOfflineOpfsDir();
    if (dir) {
      const handle = await dir.getFileHandle(fileName, { create: true });
      const writable = await handle.createWritable();
      const reader = response.body.getReader();
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        await writable.write(value);
        received += value.byteLength;
        if (contentLength > 0) onProgress?.(Math.min(99, Math.round((received / contentLength) * 100)));
      }
      await writable.close();
      saveOfflineMeta(contentId, episodeId, cleanUrl, received || contentLength);
      onProgress?.(100);
      return true;
    }
  } catch (err) {
    console.warn('OPFS offline write failed, trying Cache API:', err);
  }

  // Cache API fallback — stream Response (no giant in-memory chunk array)
  if (!('caches' in window)) return false;
  try {
    // Body may already be consumed if OPFS partially read it — always re-fetch for Cache API
    const res2 = await fetch(cleanUrl, { mode: 'cors', credentials: 'omit' });
    if (!res2.ok || !res2.body) return false;

    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const cacheKey = offlineCacheKey(contentId, episodeId);
    const length2 = Number(res2.headers.get('Content-Length') || contentLength || '0');
    const type2 = res2.headers.get('Content-Type') || contentType;

    const [forCache, forProgress] = res2.body.tee();
    void (async () => {
      const reader = forProgress.getReader();
      let received = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (length2 > 0) onProgress?.(Math.min(99, Math.round((received / length2) * 100)));
        }
      } catch {
        /* progress is best-effort */
      }
    })();
    await cache.put(
      cacheKey,
      new Response(forCache, {
        status: 200,
        headers: {
          'Content-Type': type2,
          ...(length2 ? { 'Content-Length': String(length2) } : {}),
        },
      })
    );

    saveOfflineMeta(contentId, episodeId, cleanUrl, length2);
    onProgress?.(100);
    return true;
  } catch (error) {
    console.warn('Could not cache video for offline use:', error);
    return false;
  }
};

export const getOfflineVideoUrl = async (contentId: string, episodeId?: string): Promise<string | null> => {
  const sessionKey = `offline_url_${contentId}_${episodeId || ''}`;
  const sessionUrl = sessionStorage.getItem(sessionKey);
  if (sessionUrl) return sessionUrl;

  // OPFS first
  try {
    const dir = await getOfflineOpfsDir();
    if (dir) {
      const handle = await dir.getFileHandle(offlineFileName(contentId, episodeId));
      const file = await handle.getFile();
      if (file.size > 0) {
        const blobUrl = URL.createObjectURL(file);
        sessionStorage.setItem(sessionKey, blobUrl);
        return blobUrl;
      }
    }
  } catch {
    /* not in OPFS */
  }

  // Cache API
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const matched = await cache.match(offlineCacheKey(contentId, episodeId));
    if (matched) {
      const blob = await matched.blob();
      const blobUrl = URL.createObjectURL(blob);
      sessionStorage.setItem(sessionKey, blobUrl);
      return blobUrl;
    }
  } catch (error) {
    console.warn('Error reading offline cache:', error);
  }
  return null;
};

export const removeOfflineVideo = async (contentId: string, episodeId?: string) => {
  try {
    const existing = JSON.parse(localStorage.getItem(OFFLINE_META_KEY) || '[]');
    const metaKey = offlineCacheKey(contentId, episodeId);
    localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(existing.filter((m: any) => m.key !== metaKey)));
  } catch {
    /* ignore */
  }
  sessionStorage.removeItem(`offline_url_${contentId}_${episodeId || ''}`);

  try {
    const dir = await getOfflineOpfsDir();
    if (dir) {
      await dir.removeEntry(offlineFileName(contentId, episodeId));
    }
  } catch {
    /* ignore */
  }

  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.delete(offlineCacheKey(contentId, episodeId));
  } catch {
    /* ignore */
  }
};

// ── Razorpay Subscription Purchase ──────────────────────────────────────────

export const createSubscriptionRazorpayOrder = async (data: { planId: string; userId?: string; partnerCode?: string }) => {
  return api('/app/subscription/razorpay/order', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const verifySubscriptionRazorpayPayment = async (data: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  planId: string;
  userId?: string;
  partnerCode?: string;
}) => {
  return api('/app/subscription/razorpay/verify', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const useCreateSubscriptionRazorpayOrder = () => {
  return useMutation({
    mutationFn: createSubscriptionRazorpayOrder,
  });
};

export const useVerifySubscriptionRazorpayPayment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: verifySubscriptionRazorpayPayment,
    onSuccess: async (res: any) => {
      if (res?.accessToken) {
        localStorage.setItem('appAccessToken', res.accessToken);
        localStorage.setItem('accessToken', res.accessToken);
      }
      queryClient.invalidateQueries({ queryKey: ['app-profile'] });
      queryClient.invalidateQueries({ queryKey: ['web-detail'] });
      const synced = await syncAppUserFromProfile();
      if (!synced && res) {
        persistAppSessionUser({
          subscriptionPlan: res.subscriptionPlan || res.subscriptionPlanName || 'premium',
          subscriptionPlanName: res.subscriptionPlanName || res.subscriptionPlan || null,
          subscriptionStatus: res.subscriptionStatus || 'active',
          subscriptionExpiry: res.subscriptionExpiry || null,
          subscription: true,
        });
      }
    },
  });
};

// ── Razorpay Script Loader ───────────────────────────────────────────────────

export const loadRazorpayScript = (): Promise<boolean> => {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

export interface RazorpayOptions {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color?: string };
  onSuccess: (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => void;
  onDismiss?: () => void;
}

export const openRazorpayCheckout = async (opts: RazorpayOptions): Promise<void> => {
  const loaded = await loadRazorpayScript();
  if (!loaded) throw new Error('Razorpay SDK failed to load');
  const rzp = new (window as any).Razorpay({
    key: opts.keyId,
    order_id: opts.orderId,
    amount: opts.amount,
    currency: opts.currency || 'INR',
    name: opts.name,
    description: opts.description,
    prefill: opts.prefill || {},
    theme: opts.theme || { color: '#FF8C38' },
    handler: (response: any) => opts.onSuccess(response),
    modal: {
      ondismiss: () => opts.onDismiss?.(),
    },
  });
  rzp.open();
};

// ─── App Notifications ─────────────────────────────────────────────────────────

export const useGetAppNotifications = () => {
  return useQuery({
    queryKey: ['appNotifications'],
    queryFn: async () => {
      const res = await api('/app/notifications');
      return res?.data || [];
    },
    staleTime: 60 * 1000,
  });
};

// ─── TV Shows API ──────────────────────────────────────────────────────────────

export const getTVShows = async (options?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  genre?: string;
  category?: string;
  language?: string;
  featured?: string;
  trending?: string;
  year?: string;
  contentType?: string;
}) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.search) params.append('search', options.search);
  if (options?.status) params.append('status', options.status);
  if (options?.genre) params.append('genre', options.genre);
  if (options?.category) params.append('category', options.category);
  if (options?.language) params.append('language', options.language);
  if (options?.featured) params.append('featured', options.featured);
  if (options?.trending) params.append('trending', options.trending);
  if (options?.year) params.append('year', options.year);
  if (options?.contentType) params.append('contentType', options.contentType);
  return api(`/tv-shows?${params.toString()}`);
};

export const getTVShowById = async (id: string) => {
  return api(`/tv-shows/${id}`);
};

export const createTVShow = async (data: any) => {
  return api('/tv-shows', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateTVShow = async (id: string, data: any) => {
  return api(`/tv-shows/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
};

export const deleteTVShow = async (id: string) => {
  return api(`/tv-shows/${id}`, { method: 'DELETE' });
};

export const updateTVShowStatus = async (id: string, data: { status: string; rejectionReason?: string }) => {
  return api(`/tv-shows/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
};

export const toggleTVShowFeatured = async (id: string) => {
  return api(`/tv-shows/${id}/featured`, { method: 'PATCH' });
};

export const toggleTVShowTrending = async (id: string) => {
  return api(`/tv-shows/${id}/trending`, { method: 'PATCH' });
};

export const getTVShowProcessingStatus = async (id: string) => {
  return api(`/tv-shows/${id}/processing-status`);
};

export const useTVShowProcessingStatus = (id: string, enabled = true) => {
  return useQuery({
    queryKey: ['tvshow-processing-status', id],
    queryFn: () => getTVShowProcessingStatus(id),
    enabled: !!id && enabled,
    refetchInterval: (data: any) => {
      const status = data?.data?.processingStatus;
      if (status === 'ready' || status === 'failed') return false;
      return 5000;
    },
    refetchIntervalInBackground: false,
  });
};

export const useGetTVShows = (options?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  genre?: string;
  category?: string;
  language?: string;
  featured?: string;
  trending?: string;
  year?: string;
  contentType?: string;
}) => {
  return useQuery({
    queryKey: ['tv-shows', options],
    queryFn: () => getTVShows(options),
  });
};

export const useGetTVShowById = (id: string) => {
  return useQuery({
    queryKey: ['tv-show', id],
    queryFn: () => getTVShowById(id),
    enabled: !!id,
  });
};

export const useCreateTVShow = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: createTVShow,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const useUpdateTVShow = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; data: any }>({
    mutationFn: ({ id, data }) => updateTVShow(id, data),
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
      await queryClient.invalidateQueries({ queryKey: ['tv-show', variables.id] });
    },
  });
};

export const useDeleteTVShow = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: deleteTVShow,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const useUpdateTVShowStatus = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; data: { status: string; rejectionReason?: string } }>({
    mutationFn: ({ id, data }) => updateTVShowStatus(id, data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const useToggleTVShowFeatured = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: toggleTVShowFeatured,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const useToggleTVShowTrending = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: toggleTVShowTrending,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const getPendingTvApprovals = async (options?: { page?: number; limit?: number }) => {
  const params = new URLSearchParams();
  if (options?.page) params.append('page', options.page.toString());
  if (options?.limit) params.append('limit', options.limit.toString());
  return api(`/tv-shows/pending-approvals?${params.toString()}`);
};

export const useGetPendingTvApprovals = (options?: { page?: number; limit?: number }) => {
  return useQuery({
    queryKey: ['pending-tv-approvals', options],
    queryFn: () => getPendingTvApprovals(options),
  });
};

export const approveTvShow = async (id: string) => {
  return api(`/tv-shows/item/${id}/approve`, { method: 'POST' });
};

export const rejectTvShow = async (id: string, reason: string) => {
  return api(`/tv-shows/item/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
};

export const useApproveTvShow = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: approveTvShow,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-tv-approvals'] });
      queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const useRejectTvShow = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, { id: string; reason: string }>({
    mutationFn: ({ id, reason }) => rejectTvShow(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-tv-approvals'] });
      queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
    },
  });
};

export const submitTvShowForReview = async (id: string) => {
  return api(`/tv-shows/item/${id}/submit-review`, {
    method: 'POST',
    body: JSON.stringify({ copyrightAttested: true }),
  });
};

export const useSubmitTvShowReview = () => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, string>({
    mutationFn: submitTvShowForReview,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tv-shows'] });
      queryClient.invalidateQueries({ queryKey: ['tv-show'] });
      queryClient.invalidateQueries({ queryKey: ['creator-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['pending-tv-approvals'] });
    },
  });
};

// ─── Episodes API ──────────────────────────────────────────────────────────────

export const getEpisodeList = async (options: any = {}) => {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', options.page.toString());
  if (options?.limit) params.set('limit', options.limit.toString());
  if (options?.tvShowId) params.set('tvShowId', options.tvShowId);
  if (options?.season) params.set('season', options.season.toString());
  if (options?.search) params.set('search', options.search);
  if (options?.contentType) params.set('contentType', options.contentType);
  const base = options?.basePath || '/episodes';
  return api(`${base}?${params.toString()}`);
};

export const getSeasonList = async (options: any = {}) => {
  const params = new URLSearchParams();
  if (options?.tvShowId) params.set('tvShowId', options.tvShowId);
  if (options?.contentType) params.set('contentType', options.contentType);
  const base = options?.basePath || '/episodes/seasons';
  return api(`${base}?${params.toString()}`);
};

const episodePath = (id?: string, options: any = {}, suffix = '') => {
  const base = options.basePath || '/episodes';
  const path = id ? `${base}/${id}${suffix}` : base;
  const params = new URLSearchParams();
  if (options.contentType) params.set('contentType', options.contentType);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
};

export const getEpisodeById = async (id: string, options: any = {}) => {
  return api(episodePath(id, options));
};

export const createEpisode = async (data: any, options: any = {}) => {
  return api(episodePath(undefined, options), {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const updateEpisode = async (id: string, data: any, options: any = {}) => {
  return api(episodePath(id, options), {
    method: 'PUT',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const deleteEpisode = async (id: string, options: any = {}) => {
  return api(episodePath(id, options), { method: 'DELETE' });
};

export const toggleEpisodeLock = async (id: string, isLocked: boolean, options: any = {}) => {
  return api(episodePath(id, options, '/lock'), {
    method: 'PATCH',
    body: JSON.stringify({ isLocked }),
    headers: { 'Content-Type': 'application/json' },
  });
};

export const useGetEpisodeList = (options: any) => {
  return useQuery({
    queryKey: ['episode-list', options],
    queryFn: () => getEpisodeList(options),
  });
};

export const useGetSeasonList = (options: any) => {
  return useQuery({
    queryKey: ['season-list', options],
    queryFn: () => getSeasonList(options),
  });
};

export const useGetEpisodeById = (id: string, options: any = {}) => {
  return useQuery({
    queryKey: ['episode', id, options],
    queryFn: async () => {
      const result = await getEpisodeById(id, options);
      return result.data;
    },
    enabled: !!id,
  });
};

export const useCreateEpisode = (options: any = {}) => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (data: any) => createEpisode(data, options),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['episode-list'] });
      queryClient.invalidateQueries({ queryKey: ['season-list'] });
    },
  });
};

export const useUpdateEpisode = (options: any = {}) => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, data }: { id: string; data: any }) => updateEpisode(id, data, options),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['episode-list'] });
      queryClient.invalidateQueries({ queryKey: ['episode', variables.id] });
    },
  });
};

export const useDeleteEpisode = (options: any = {}) => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: (id: string) => deleteEpisode(id, options),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['episode-list'] });
      queryClient.invalidateQueries({ queryKey: ['season-list'] });
    },
  });
};

export const useToggleEpisodeLock = (options: any = {}) => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, any>({
    mutationFn: ({ id, isLocked }: { id: string; isLocked: boolean }) =>
      toggleEpisodeLock(id, isLocked, options),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['episode-list'] });
    },
  });
};


export const getAppSeriesDetail = async (id: string) => {
  return api(`/app/series/${id}`);
};

export const useGetAppSeriesDetail = (id: string) => {
  return useQuery({
    queryKey: ['app-series', id],
    queryFn: async () => {
      const res = await getAppSeriesDetail(id);
      return res.data;
    },
    enabled: !!id,
  });
};


// ---------------------------------------------------------------------------
// Shorts page (vertical series): banners + categories
// ---------------------------------------------------------------------------
const shotsApi = (path: string, method = "GET", body?: unknown) =>
  api(`/web-series/shots${path}`, {
    method,
    useAdminToken: true,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  } as any);

export const useShotsBanners = () =>
  useQuery({ queryKey: ["shots-banners"], queryFn: () => shotsApi("/banners") });

export const useShotsCategories = () =>
  useQuery({ queryKey: ["shots-categories"], queryFn: () => shotsApi("/categories") });

const useShotsMutation = <T = any>(fn: (v: T) => Promise<any>, key: string) => {
  const queryClient = useQueryClient();
  return useMutation<any, Error, T>({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [key] });
      queryClient.invalidateQueries({ queryKey: ["shots-categories"] });
    },
  });
};

export const useSaveShotsBanner = () =>
  useShotsMutation<{ id?: string; data: any }>(
    ({ id, data }) => (id ? shotsApi(`/banners/${id}`, "PUT", data) : shotsApi("/banners", "POST", data)),
    "shots-banners",
  );
export const useDeleteShotsBanner = () =>
  useShotsMutation<string>((id) => shotsApi(`/banners/${id}`, "DELETE"), "shots-banners");
export const useSaveShotsCategory = () =>
  useShotsMutation<{ id?: string; data: any }>(
    ({ id, data }) => (id ? shotsApi(`/categories/${id}`, "PUT", data) : shotsApi("/categories", "POST", data)),
    "shots-categories",
  );
export const useDeleteShotsCategory = () =>
  useShotsMutation<string>((id) => shotsApi(`/categories/${id}`, "DELETE"), "shots-categories");
