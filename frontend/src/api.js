const API = import.meta.env.VITE_API_URL || "http://localhost:8000";
export async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const send = (token) => fetch(`${API}${path}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  let response = await send(localStorage.getItem("token"));
  if (response.status === 401 && path !== "/auth/refresh" && localStorage.getItem("refreshToken")) {
    try {
      const refreshResponse = await fetch(`${API}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: localStorage.getItem("refreshToken") }) });
      if (!refreshResponse.ok) throw new Error("Refresh failed");
      const tokens = await refreshResponse.json();
      localStorage.setItem("token", tokens.access_token);
      localStorage.setItem("refreshToken", tokens.refresh_token);
      response = await send(tokens.access_token);
    } catch {
      localStorage.removeItem("token");
      localStorage.removeItem("refreshToken");
    }
  }
  const data =
    response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "Request failed");
  return data;
}
