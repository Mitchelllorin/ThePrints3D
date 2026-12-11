import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

/**
 * The arena's vibrations, the same in every app. Through the phone's haptic
 * motor in the Play build (Capacitor Haptics, which also brings the vibrate
 * permission); navigator.vibrate in a browser. Never throws.
 *
 *   partFailed  a firm knock when a part fails
 *   win         a run ends with a part standing: two quick taps and a hold
 *   lose        a run ends with the part failed: one long buzz
 */
const native = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};
const web = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* no vibration on this device */
  }
};

export function buzzPartFailed(): void {
  if (native()) void Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {});
  else web(60);
}

export function buzzWin(): void {
  if (native()) {
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
    setTimeout(() => void Haptics.vibrate({ duration: 250 }).catch(() => {}), 220);
  } else web([40, 60, 40, 60, 250]);
}

export function buzzLose(): void {
  if (native()) {
    void Haptics.notification({ type: NotificationType.Error }).catch(() => {});
    setTimeout(() => void Haptics.vibrate({ duration: 450 }).catch(() => {}), 150);
  } else web([450]);
}
