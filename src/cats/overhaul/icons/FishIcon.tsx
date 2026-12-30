const FishIcon = ({ className }: { className?: string }) => (
  <svg
    role="img"
    aria-label="treats"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    className={className}
    fill="currentColor"
    color="#00A5E0"
  >
    {/* A plump, cute fish with soft curves and a distinct tail */}
    <path d="M2,12 C3,5,10,4,16,7 L22,4 Q19,12,22,20 L16,17 C10,20,3,19,2,12Z" />
  </svg>
);

export default FishIcon; 