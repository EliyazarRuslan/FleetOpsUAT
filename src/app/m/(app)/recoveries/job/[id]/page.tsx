// Recovery-tab alias for the detailing/recovery form. Same form, same [id]
// param — but the path lives under /m/recoveries so the bottom nav keeps the
// Recovery tab active (opening a recovery job must never land on "Jobs").
export { default } from '@/app/m/(app)/assignments/detailing/[id]/page';
