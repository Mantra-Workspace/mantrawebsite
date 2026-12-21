import { toast as glassToast } from "@/components/liquid-glass/glass-toast";

// Mantra's toast helpers, backed by Liquid Glass's GlassToaster.
// Same shape the app used before (success, error, message, dismiss), so callers do not change.
type ToastOptions = Parameters<typeof glassToast>[1];

export const toast = Object.assign(
  (message: string, options?: ToastOptions) => glassToast(message, options),
  {
    success: glassToast.success,
    error: glassToast.error,
    info: glassToast.info,
    warning: glassToast.warning,
    loading: glassToast.loading,
    promise: glassToast.promise,
    update: glassToast.update,
    dismiss: glassToast.dismiss,
    message: (message: string, options?: ToastOptions) => glassToast.info(message, options),
  },
);
