// Componenti di base dell'interfaccia.
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './theme';

export function Btn({ label, onPress, kind = 'plain', small, style, disabled }) {
  return (
    <Pressable onPress={onPress} disabled={disabled}
      style={({ pressed }) => [s.btn, kind === 'accent' && s.accent, kind === 'ghost' && s.ghost, kind === 'danger' && s.danger,
        small && s.small, pressed && { opacity: 0.75 }, disabled && { opacity: 0.4 }, style]}>
      <Text style={[s.btnText, kind === 'accent' && { color: '#fff' }, kind === 'danger' && { color: C.coral }, small && { fontSize: 13 }]}>{label}</Text>
    </Pressable>
  );
}

// Pannello che sale dal basso
export function Sheet({ visible, title, onClose, children, scroll = true }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.sheetWrap} pointerEvents="box-none">
        <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={s.grip} />
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12}><Text style={s.close}>Chiudi</Text></Pressable>
          </View>
          {scroll ? <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520 }}>{children}</ScrollView> : children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const s = StyleSheet.create({
  btn: { backgroundColor: C.chrome3, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  accent: { backgroundColor: C.coral },
  ghost: { backgroundColor: 'transparent' },
  danger: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#5a3a33' },
  small: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8 },
  btnText: { color: C.text, fontSize: 15, fontWeight: '600' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.chrome2, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 8 },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#555', marginBottom: 8 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sheetTitle: { color: C.text, fontSize: 17, fontWeight: '700' },
  close: { color: C.orange, fontSize: 15 },
});
