import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { useMountEffect } from "@/lib/use-mount-effect";
import { createStyleHook } from "@/settings/theme-provider";

const MARK_SIZE = 76;
const PULSE_MS = 180;
// The app starts on a JS timer rather than the animation's own callback, so a
// cosmetic animation can never hold the app on this screen.
const HOLD_MS = 420;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export function BrandLoadingView({
  animated = false,
  onAnimationComplete,
}: {
  animated?: boolean;
  onAnimationComplete?: () => void;
}) {
  const styles = useStyles();
  const reducedMotion = useReducedMotion();
  const shouldAnimate = animated && !reducedMotion;
  // Starts exactly like the native splash (same mark, same size), so there is
  // no flash at the hand-off; then a short breath before the app appears.
  const markScale = useSharedValue(1);

  useMountEffect(() => {
    if (!shouldAnimate) {
      onAnimationComplete?.();
      return;
    }

    const timing = { duration: PULSE_MS, easing: EASE_OUT };
    markScale.set(withSequence(withTiming(0.9, timing), withTiming(1, timing)));
    const timer = setTimeout(() => onAnimationComplete?.(), HOLD_MS);
    return () => clearTimeout(timer);
  });

  const markStyle = useAnimatedStyle(() => ({
    transform: [{ scale: markScale.get() }],
  }));

  return (
    <View
      accessible
      accessibilityLabel="Loading Timbre"
      accessibilityRole="progressbar"
      style={styles.container}
    >
      <Animated.View style={[styles.mark, markStyle]}>
        <Image
          contentFit="contain"
          source={require("../../assets/images/splash-icon.png")}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

const useStyles = createStyleHook((Colors) => ({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.brandBackgroundTop,
  },
  mark: {
    width: MARK_SIZE,
    height: MARK_SIZE,
  },
}));
