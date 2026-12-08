import "./Spinner.css";

// The app's one loading indicator: a spinning circle. Screen readers hear
// `label`; it is not shown on screen.
//   <Spinner label="Loading profile" />  centred in its section
//   <Spinner fullScreen />                centred in the whole screen
//   <Spinner inline label="Saving" />     small, in a busy button
function Spinner({ label = "Loading", fullScreen = false, inline = false }) {
  const className = [
    "spinner",
    fullScreen && "spinner--full-screen",
    inline && "spinner--inline",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={className} role="status">
      <span className="spinner-circle" aria-hidden="true" />
      <span className="spinner-label">{label}</span>
    </span>
  );
}

export default Spinner;
