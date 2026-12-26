import { TextField } from '@mui/material';
import { useStanzaBeatOneInput } from '../hooks/useStanzaBeatOneInput';

/**
 * The "Beat 1 (ms)" box in the Detect and Tap tempo dialogs. It owns its text, so a dialog closed
 * with Escape mid-edit opens clean next time.
 */
export default function StanzaBeatOneField(props: Parameters<typeof useStanzaBeatOneInput>[0]) {
  const input = useStanzaBeatOneInput(props);
  return (
    <TextField
      size="small"
      fullWidth
      {...input}
      sx={{ '& .MuiOutlinedInput-root': { borderRadius: 1 } }}
      slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Beat 1 offset in milliseconds' } }}
    />
  );
}
