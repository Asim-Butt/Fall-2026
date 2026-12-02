import { NavLink } from "react-router";

type NavbarProps = {
  username: string | null;
  unreadCount: number;
  onLogout: () => void;
};

export default function Navbar({ username, unreadCount, onLogout }: NavbarProps) {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? "nav-link active" : "nav-link";

  return (
    <header className="navbar">
      <NavLink to="/" className="nav-brand">
        LEEP
      </NavLink>

      <nav className="nav-links">
        <NavLink to="/" end className={linkClass}>
          Home
        </NavLink>
        <NavLink to="/tracks" className={linkClass}>
          Browse
        </NavLink>
        <NavLink to="/upload" className={linkClass}>
          Upload
        </NavLink>
        <NavLink to="/artists" className={linkClass}>
          Artists
        </NavLink>
        <NavLink to="/notifications" className={linkClass}>
          Notifications
          {unreadCount > 0 && <span className="nav-badge">{unreadCount}</span>}
        </NavLink>
      </nav>

      <div className="nav-account">
        {username ? (
          <>
            <span className="nav-user">{username}</span>
            <button type="button" className="secondary" onClick={onLogout}>
              Log out
            </button>
          </>
        ) : (
          <>
            <NavLink to="/login" className="nav-login">
              Log in
            </NavLink>
            <NavLink to="/register" className="nav-cta">
              Register
            </NavLink>
          </>
        )}
      </div>
    </header>
  );
}
