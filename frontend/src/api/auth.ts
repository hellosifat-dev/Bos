import apiClient from './client'
import type { ApiResponse, AuthSession, MeResponse, User } from '@/types'

export interface LoginPayload  { email?: string; phone?: string; password: string }
export interface RegisterPayload { name: string; email: string; phone?: string; password: string; password_confirmation?: string }
export interface AuthTokenData { user: User; token: string | null; requires_2fa?: boolean; requires_otp?: boolean }
export interface TwoFactorSetup { secret: string; qr_url: string }

export const authApi = {
  login:           (data: LoginPayload)            => apiClient.post<ApiResponse<AuthTokenData>>('/auth/login', data),
  register:        (data: RegisterPayload)         => apiClient.post<ApiResponse<AuthTokenData>>('/auth/register', data),
  logout:          ()                              => apiClient.post<ApiResponse>('/auth/logout'),
  me:              ()                              => apiClient.get<ApiResponse<MeResponse>>('/auth/me'),
  forgotPassword:  (email: string)                 => apiClient.post<ApiResponse>('/auth/forgot-password', { email }),
  resetPassword:   (data: { token: string; email: string; password: string; password_confirmation: string }) =>
                                                      apiClient.post<ApiResponse>('/auth/reset-password', data),
  sendOtp:         (data: { email?: string; phone?: string; type: string }) =>
                                                      apiClient.post<ApiResponse>('/auth/send-otp', data),
  verifyOtp:       (data: { email?: string; phone?: string; code: string; type: string }) =>
                                                      apiClient.post<ApiResponse<AuthTokenData>>('/auth/verify-otp', data),
  /** Requires the current password; 422 when 2FA is already on. */
  enable2FA:       (password: string)              => apiClient.post<ApiResponse<TwoFactorSetup>>('/auth/2fa/enable', { password }),
  disable2FA:      (data: { code: string; password: string }) => apiClient.post<ApiResponse>('/auth/2fa/disable', data),
  verify2FA:       (data: { code: string })         => apiClient.post<ApiResponse<AuthTokenData>>('/auth/2fa/verify', data),
  sessions:        ()                              => apiClient.get<ApiResponse<AuthSession[]>>('/auth/sessions'),
  revokeSession:   (id: number | string)           => apiClient.delete<ApiResponse>(`/auth/sessions/${id}`),
}
