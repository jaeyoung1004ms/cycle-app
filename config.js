// 서버 설정 — README의 "Supabase 연결" 단계를 마친 뒤 값을 채워 넣으세요.
// 비워 두면 앱은 이 기기에만 저장하는 "로컬 모드"로 동작합니다.
window.APP_CONFIG = {
  appName: '주기 달력',
  supabaseUrl: 'https://yqzyfesyiyqjatxmkrcm.supabase.co',        // 예: 'https://abcdefgh.supabase.co'
  supabaseAnonKey: 'sb_publishable_juMG2x50pBAZMZC3JmX31w_tlwGU04J',    // Project Settings > API > anon public 키 (공개돼도 되는 키)
  googleLogin: false,     // Supabase에 Google 로그인을 설정한 뒤 true로
  vapidPublicKey: 'BKUMDrG8ypsJEs-k_-PtaxJDN456QwC_uKB4Aw_ap-QfE8BimU7jfNw5S1r_gr3Tg5k7p-J1UEH2lnQSRjujjuo'      // 웹 푸시용 공개 키 (README 참고)
};
