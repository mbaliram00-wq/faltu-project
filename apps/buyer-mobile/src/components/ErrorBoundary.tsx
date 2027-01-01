import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { logError } from '../observability/logger';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

// ponytail: thin wrapper to inject theme into class component
function ThemedFallback({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  return (
    <View style={[styles.box, { backgroundColor: colors.bg }]}>
      <Text style={[styles.title, { color: colors.statusError }]}>{t('error.screenTitle')}</Text>
      <Text style={[styles.msg, { color: colors.textMuted }]}>{t('error.screenBody')}</Text>
      <TouchableOpacity style={[styles.btn, { backgroundColor: colors.accent }]} onPress={onRetry} accessibilityRole="button">
        <Text style={[styles.btnText, { color: colors.textOnAccentPrimary }]}>{t('error.tryAgain')}</Text>
      </TouchableOpacity>
    </View>
  );
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback?: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; fallback?: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(e: unknown): ErrorBoundaryState {
    const msg = e instanceof Error ? e.message : String(e);
    return { hasError: true, message: msg };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    logError('ErrorBoundary', error, { componentStack: errorInfo.componentStack ?? undefined });
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return <ThemedFallback message={this.state.message} onRetry={() => this.setState({ hasError: false, message: '' })} />;
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  box: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  msg: { fontSize: 13, textAlign: 'center', marginBottom: 16 },
  btn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
  btnText: { fontWeight: '600', fontSize: 14 },
});
