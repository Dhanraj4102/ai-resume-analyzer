import { Form, Link, useLocation, useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "~/root";

const Navbar = () => {
  const { pathname } = useLocation();
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const user = rootData?.user ?? null;

  const initials = user?.name
    ? user.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || "")
        .join("")
    : "";

  return (
    <nav className="navbar">
      <Link to="/" prefetch="intent" className="shrink-0">
        <p className="text-lg sm:text-2xl font-bold text-gradient tracking-tight">
          RESUMIND
        </p>
      </Link>

      <div className="flex items-center gap-1 sm:gap-2.5">
        {user ? (
          <>
            <Link
              to="/account"
              prefetch="intent"
              title={`Account settings (${user.email})`}
              className="flex items-center gap-2 pr-1 sm:pr-2.5 sm:border-r sm:border-gray-200 max-w-[170px] hover:opacity-80 transition-opacity"
            >
              <span className="size-7 rounded-full bg-indigo-50 text-[#4957eb] text-xs font-bold flex items-center justify-center shrink-0">
                {initials || "U"}
              </span>
              <span className="hidden md:inline text-xs font-medium text-gray-700 truncate">
                {user.name}
              </span>
            </Link>

            {pathname !== "/wipe" && (
              <Link
                to="/wipe"
                prefetch="intent"
                className="text-xs sm:text-sm font-medium text-gray-600 hover:text-gray-900 px-2 sm:px-3 py-2 rounded-full hover:bg-gray-100 transition-colors whitespace-nowrap"
              >
                Storage
              </Link>
            )}

            <Link
              to="/upload"
              prefetch="intent"
              className="primary-button !w-fit text-xs sm:text-sm !px-3 sm:!px-5 !py-2 whitespace-nowrap"
            >
              <span className="sm:hidden">Upload</span>
              <span className="hidden sm:inline">Upload Resume</span>
            </Link>

            <Form
              method="post"
              action="/auth"
              className="!w-fit !flex-row !items-center !gap-0"
            >
              <input type="hidden" name="intent" value="logout" />
              <button
                type="submit"
                className="text-xs sm:text-sm font-medium text-gray-600 hover:text-red-600 hover:bg-red-50 px-2 sm:px-3 py-2 rounded-full transition-colors cursor-pointer whitespace-nowrap"
              >
                Logout
              </button>
            </Form>
          </>
        ) : (
          <Link
            to="/auth"
            prefetch="intent"
            className="primary-button !w-fit text-xs sm:text-sm !px-4 sm:!px-5 !py-2 whitespace-nowrap"
          >
            Sign In
          </Link>
        )}
      </div>
    </nav>
  );
};

export default Navbar;
