
import { useEffect, useState } from "react";

import {
  BookOpen,
  BriefcaseBusiness,
  GraduationCap,
  Laptop,
  Wallet,
  Heart,
  Dumbbell,
  Plane,
  Gamepad2,
  Search,
  Menu,
  X,
  ArrowRight,
  Sparkles,
  Users,
  Library,
  ShoppingBag,
  Share2,
  Copy,
  MessageCircle,
  ChevronLeft,
  Link2,
} from "lucide-react";

import {
  onAuthStateChanged,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from "firebase/auth";

import { auth, googleProvider, authReady, firebaseConfigError } from "./firebase";
import { getProducts, getCategories } from "./services/productService";
import AdminDashboard from "./components/AdminDashboard";
import CampusDashboard from "./components/CampusDashboard";
import { paystackApi } from "./services/campusApi";
import {
  WHATSAPP_NUMBER,
  productUrl,
  shareProduct as shareProductNative,
  shareToWhatsApp,
  copyProductDetails,
} from "./shareUtils";

import QuantumFieldBackground from "./components/QuantumFieldBackground";
import "./App.css";

const ADMIN_EMAIL = "joicebarasa7@gmail.com";

const categoryDesign = [
  { name: "Social Media & Digital Culture", icon: Laptop, description: "Social media, content creation and digital trends" },
  { name: "Jobs & Careers", icon: BriefcaseBusiness, description: "Career guidance, CVs and job opportunities" },
  { name: "Kids Learning & Education", icon: GraduationCap, description: "Learning materials and activities for children" },
  { name: "Online Work & Digital Income", icon: Wallet, description: "Online work, digital skills and earning opportunities" },
  { name: "Technology & AI", icon: Laptop, description: "Technology, artificial intelligence and software" },
  { name: "Business & Entrepreneurship", icon: BriefcaseBusiness, description: "Business ideas, planning and entrepreneurship" },
  { name: "Money & Personal Finance", icon: Wallet, description: "Saving, budgeting and financial management" },
  { name: "Life Skills & Personal Development", icon: Sparkles, description: "Personal growth, confidence and practical life skills" },
  { name: "Travel, Adventure & Tourism", icon: Plane, description: "Travel guides, destinations and adventures" },
  { name: "Gaming & eFootball", icon: Gamepad2, description: "Gaming guides, eFootball and gaming resources" },
  { name: "Professional & Course Resources", icon: BookOpen, description: "Professional learning and course materials" },
  { name: "Project Ideas & Project Resources", icon: Library, description: "Project inspiration, guides and practical resources" },
  { name: "Beauty & Personal Care", icon: Heart, description: "Beauty, grooming and personal care guidance" },
  { name: "Sports, Football & Fitness", icon: Dumbbell, description: "Sports training, football and fitness plans" },
  { name: "Teachers & Teaching Resources", icon: GraduationCap, description: "Teaching materials, lesson plans and worksheets" },
  { name: "Health, Wellness & Healthy Living", icon: Heart, description: "Healthy habits, wellness and everyday wellbeing" },
  { name: "Campus Life & First-Year Survival", icon: GraduationCap, description: "Campus guides, student life and opportunities" },
  { name: "Workers, Family & Better Living", icon: Users, description: "Work-life balance, family and everyday living" },
];

function App() {
  const [search, setSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [adminView, setAdminView] = useState(false);
  const [workerView, setWorkerView] = useState(false);
  const [toast, setToast] = useState("");

  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [authMode, setAuthMode] = useState("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const isAdmin =
    user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference");
    const paymentState = params.get("payment");
    if (!reference || !paymentState || !user) return;
    let active = true;
    if (paymentState === "paystack") {
      paystackApi("verify", { reference })
        .then((result) => { if (active) setToast(result.status === "completed" ? "Paystack payment confirmed. Your service has been activated." : "Payment status: " + result.status + "."); })
        .catch((error) => { if (active) setToast(error.message || "We could not verify your payment yet."); })
        .finally(() => { if (active) window.history.replaceState({}, document.title, window.location.pathname); });
    } else if (paymentState === "cancelled") {
      setToast("Checkout was cancelled. No service has been activated.");
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    return () => { active = false; };
  }, [user]);

  // Firebase authentication listener
  useEffect(() => {
    let unsubscribe = () => {};
    let active = true;

    async function startAuthListener() {
      if (!auth) {
        setAuthError(firebaseConfigError || "Firebase could not initialize.");
        setAuthLoading(false);
        return;
      }

      try {
        await authReady;

        if (!active) return;

        console.log(
          "ENEMIND Firebase project:",
          auth.app.options.projectId
        );

        unsubscribe = onAuthStateChanged(
          auth,
          (currentUser) => {
            console.log(
              "ENEMIND authentication state:",
              currentUser
            );

            console.log(
              "ENEMIND user email:",
              currentUser?.email || "Not signed in"
            );

            setUser(currentUser);
            setAdminView(false);
            setWorkerView(Boolean(currentUser));
            setAuthLoading(false);
          },
          (authError) => {
            console.error(
              "ENEMIND authentication listener error:",
              authError
            );

            setAuthError(
              authError.message || "Authentication error."
            );

            setAuthLoading(false);
          }
        );
      } catch (err) {
        console.error("ENEMIND Firebase initialization error:", err);
        setAuthError(err.message || "Firebase could not initialize.");
        setAuthLoading(false);
      }
    }

    startAuthListener();

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Google popup sign-in
  const handleGoogleSignIn = async () => {
    if (!auth || !googleProvider) {
      setAuthError(firebaseConfigError || "Firebase is not available.");
      return;
    }

    try {
      setAuthLoading(true);
      setAuthError("");

      await authReady;

      console.log("ENEMIND starting Google popup sign-in...");
      console.log(
        "ENEMIND Firebase project:",
        auth.app.options.projectId
      );

      const result = await signInWithPopup(auth, googleProvider);

      console.log(
        "ENEMIND Google sign-in successful:",
        result.user.email
      );

      setUser(result.user);
      setAuthError("");
    } catch (err) {
      console.error("ENEMIND Google sign-in error:", err);

      if (err.code === "auth/popup-blocked") {
        setAuthError(
          "Your browser blocked the Google sign-in popup. Allow popups for this website and try again."
        );
      } else if (err.code === "auth/popup-closed-by-user") {
        setAuthError(
          "The Google sign-in window was closed before sign-in completed."
        );
      } else if (err.code === "auth/unauthorized-domain") {
        setAuthError(
          "This website domain is not authorized in Firebase Authentication."
        );
      } else if (err.code === "auth/operation-not-allowed") {
        setAuthError(
          "Google sign-in is not enabled in Firebase Authentication."
        );
      } else if (err.code === "auth/network-request-failed") {
        setAuthError(
          "A network error interrupted sign-in. Check your internet connection and try again."
        );
      } else {
        setAuthError(
          err.message || "Google sign-in failed. Please try again."
        );
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailAuth = async (event) => {
    event.preventDefault();
    if (!auth || !authEmail.trim() || !authPassword) return;
    setAuthLoading(true);
    setAuthError("");
    try {
      await authReady;
      if (authMode === "signup") {
        if (authPassword !== confirmPassword) {
          setAuthError("Your passwords do not match.");
          return;
        }
        if (authPassword.length < 6) {
          setAuthError("Your password must contain at least 6 characters.");
          return;
        }
        const result = await createUserWithEmailAndPassword(auth, authEmail.trim(), authPassword);
        setUser(result.user);
      } else {
        const result = await signInWithEmailAndPassword(auth, authEmail.trim(), authPassword);
        setUser(result.user);
      }
    } catch (err) {
      const messages = {
        "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
        "auth/invalid-email": "Enter a valid email address.",
        "auth/invalid-credential": "The email or password is incorrect.",
        "auth/user-not-found": "No account was found. Create an account first.",
        "auth/weak-password": "Choose a stronger password with at least 6 characters.",
        "auth/too-many-requests": "Too many attempts. Please wait and try again.",
      };
      setAuthError(messages[err.code] || err.message || "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!authEmail.trim()) {
      setAuthError("Enter your email address first, then choose forgot password.");
      return;
    }
    try {
      setAuthLoading(true);
      setAuthError("");
      await sendPasswordResetEmail(auth, authEmail.trim());
      setAuthError("Password reset email sent. Check your inbox.");
    } catch (err) {
      setAuthError(err.message || "Unable to send password reset email.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Sign out
  const handleSignOut = async () => {
    try {
      setAuthError("");
      if (auth) await signOut(auth);
      setUser(null);
      setAdminView(false);
      setWorkerView(false);
      console.log("ENEMIND signed out successfully.");
    } catch (err) {
      console.error("ENEMIND sign-out error:", err);
      setAuthError(err.message || "Unable to sign out.");
    }
  };

  // Load public categories and published products
  useEffect(() => {
    let active = true;

    async function loadStore() {
      try {
        setLoading(true);
        setError("");

        const [categoryData, productData] = await Promise.all([
          getCategories(),
          getProducts(),
        ]);

        if (!active) return;

        setCategories(
          categoryData.map((item) => {
            const design = categoryDesign.find(
              (category) => category.name === item.name
            );

            return {
              ...item,
              icon: design?.icon || BookOpen,
              description:
                item.description || design?.description || "",
            };
          })
        );

        const mappedProducts = productData.map((item) => ({
            id: item.product_code,
            databaseId: item.id,
            title: item.title,
            category: item.categories?.name || "General",
            description:
              item.short_description || item.description || "",
            fullDescription:
              item.description || item.short_description || "",
            price: Number(item.price),
            currency: item.currency || "KES",
            image: item.cover_image_url || "",
            badge: item.categories?.name || "ENEMIND resource",
          }));

        setProducts(mappedProducts);

        // Open a product directly from a shared link (?product=CODE)
        const code = new URLSearchParams(window.location.search).get("product");
        const match = code
          ? mappedProducts.find((item) => item.id.toLowerCase() === code.toLowerCase())
          : null;
        if (match) {
          setSelectedProduct(match);
          window.setTimeout(
            () => document.getElementById("store")?.scrollIntoView(),
            150
          );
        }

        console.log("ENEMIND categories loaded:", categoryData.length);
        console.log("ENEMIND products loaded:", productData.length);
      } catch (err) {
        console.error("ENEMIND store loading error:", err);

        if (active) {
          setError(
            "We couldn't load the store. Please check your connection and try again."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadStore();

    return () => {
      active = false;
    };
  }, []);

  const filteredCategories = categories.filter((category) =>
    `${category.name} ${category.description || ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  const filteredProducts = products.filter((product) => {
    const matchesCategory =
      selectedCategory === "All" ||
      product.category === selectedCategory;

    const matchesSearch =
      `${product.title} ${product.description} ${product.category}`
        .toLowerCase()
        .includes(productSearch.toLowerCase());

    return matchesCategory && matchesSearch;
  });

  const showToast = (message) => {
    setToast(message);
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => setToast(""), 2600);
  };

  const orderProduct = async (product) => {
    try {
      if (!product.databaseId) throw new Error("This resource is not available for online checkout.");
      const checkout = await paystackApi("initialize", {
        purpose: "library_purchase",
        product_id: product.databaseId,
      });
      window.location.assign(checkout.redirect_url);
    } catch (err) {
      showToast(err.message || "Could not start Paystack checkout.");
    }
  };

  const handleShare = async (product) => {
    const result = await shareProductNative(product);
    if (result === "copied") showToast("Product details copied.");
  };

  const handleCopyDetails = async (product) => {
    const ok = await copyProductDetails(product);
    showToast(ok ? "Product details copied." : "Could not copy automatically.");
  };

  const copyProductLink = async (product) => {
    try {
      await navigator.clipboard.writeText(productUrl(product));
      showToast("Product link copied.");
    } catch {
      showToast("Could not copy automatically.");
    }
  };

  if (authLoading) {
    return (
      <div className="auth-screen">
        <div className="auth-brand">
          <img src={`${import.meta.env.BASE_URL}enemind.jpg`} alt="Enemind logo" />
          <span>enemind</span>
        </div>
        <div className="auth-loading-mark" aria-label="Loading" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-page">
        <QuantumFieldBackground />
        <header className="navbar auth-navbar">
          <a className="brand" href="#" aria-label="Enemind home">
            <img className="brand-logo" src={`${import.meta.env.BASE_URL}enemind.jpg`} alt="Enemind logo" />
            <span>enemind</span>
          </a>
          <nav className="auth-nav-actions" aria-label="Account navigation">
            <button type="button" className={authMode === "signin" ? "auth-nav-link active" : "auth-nav-link"} onClick={() => { setAuthMode("signin"); setAuthError(""); }}>Sign in</button>
            <button type="button" className="auth-nav-create" onClick={() => { setAuthMode("signup"); setAuthError(""); }}>Create account</button>
          </nav>
        </header>
        <main className="auth-screen">
          <section className="auth-panel">
            <div className="auth-panel-heading">
              <div className="auth-partner-logos" aria-label="Technology and payment ecosystem">
                <div className="auth-partner-logo binance-logo" title="Binance" aria-label="Binance">
                  <svg viewBox="0 0 40 40" role="img" aria-hidden="true">
                    <path fill="#F3BA2F" d="M20 2.5 26.1 8.6 20 14.7 13.9 8.6 20 2.5Zm-8.6 8.6 6.1 6.1-6.1 6.1-6.1-6.1 6.1-6.1Zm17.2 0 6.1 6.1-6.1 6.1-6.1-6.1 6.1-6.1ZM20 19.7l6.1 6.1-6.1 6.1-6.1-6.1 6.1-6.1Zm0-8.6 4.3 4.3-4.3 4.3-4.3-4.3 4.3-4.3Z"/>
                  </svg>
                  <span>Binance</span>
                </div>
                <div className="auth-partner-logo sheets-logo" title="Google Sheets" aria-label="Google Sheets">
                  <svg viewBox="0 0 40 40" role="img" aria-hidden="true">
                    <path fill="#188038" d="M9 3h15l8 8v24a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/>
                    <path fill="#34A853" d="M24 3v8h8Z"/>
                    <path fill="#fff" d="M12 16h16v13H12z"/>
                    <path fill="#34A853" d="M12 20h16v1.8H12zm0 4h16v1.8H12zm5-8h1.8v13H17z"/>
                  </svg>
                  <span>Sheets</span>
                </div>
                <div className="auth-partner-logo vscode-logo" title="Visual Studio Code" aria-label="Visual Studio Code">
                  <svg viewBox="0 0 40 40" role="img" aria-hidden="true">
                    <path fill="#007ACC" d="M29.5 2.8 13.2 17.1 5.4 11.2 2 13.1v13.8l3.4 1.9 7.8-5.9 16.3 14.3L38 34V6l-8.5-3.2ZM6.8 20l5.1-3.8v7.6L6.8 20Zm7.9 0L29 8.4v23.2L14.7 20Z"/>
                  </svg>
                  <span>VS Code</span>
                </div>
                <div className="auth-partner-logo airtel-logo" title="Airtel" aria-label="Airtel">
                  <img src="https://upload.wikimedia.org/wikipedia/commons/d/da/Airtel_Africa_logo.svg" alt="Airtel logo" />
                  <span>Airtel</span>
                </div>
              </div>
              <span className="auth-kicker">WELCOME TO ENEMIND</span>
              <h1>{authMode === "signup" ? "Create your account" : "Welcome back"}</h1>
              <p>{authMode === "signup" ? "Join Enemind and get started." : "Sign in to continue to your Enemind account."}</p>
            </div>
            <button className="google-signin-button auth-google-button" onClick={handleGoogleSignIn} disabled={authLoading}>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 38.04 46.98 31.85 46.98 24.55Z"/>
                <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.88.93 7.55 2.56 10.78l7.97-6.19Z"/>
                <path fill="#34A853" d="M24 48c6.48 0 11.94-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.9 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.97 6.19C6.51 42.62 14.62 48 24 48Z"/>
              </svg>
              Continue with Google
            </button>
            <div className="auth-divider"><span>or continue with email</span></div>
            <form className="auth-form" onSubmit={handleEmailAuth}>
              <label htmlFor="auth-email">Email address</label>
              <input id="auth-email" type="email" autoComplete="email" placeholder="you@example.com" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} required />
              <label htmlFor="auth-password">Password</label>
              <div className="auth-password-wrap">
                <input id="auth-password" type={showPassword ? "text" : "password"} autoComplete={authMode === "signup" ? "new-password" : "current-password"} placeholder="Enter your password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} required />
                <button type="button" className="auth-show-password" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button>
              </div>
              {authMode === "signup" && (
                <>
                  <label htmlFor="auth-confirm-password">Confirm password</label>
                  <input id="auth-confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" placeholder="Confirm your password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
                </>
              )}
              {authError && <div className="auth-form-error" role="alert">{authError}</div>}
              <button className="auth-submit-button" type="submit" disabled={authLoading}>{authMode === "signup" ? "Create account" : "Sign in"}</button>
            </form>
            {authMode === "signin" && <button className="auth-forgot-button" type="button" onClick={handlePasswordReset}>Forgot password?</button>}
            <p className="auth-switch">{authMode === "signup" ? "Already have an account?" : "New to Enemind?"}{" "}
              <button type="button" onClick={() => { setAuthMode(authMode === "signup" ? "signin" : "signup"); setAuthError(""); setConfirmPassword(""); }}>{authMode === "signup" ? "Sign in" : "Create an account"}</button>
            </p>
          </section>
          <p className="auth-legal">By continuing, you agree to use Enemind responsibly.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="navbar">
        <a
          className="brand"
          href="#"
          onClick={() => { setAdminView(false); setWorkerView(false); }}
        >
          <img
            className="brand-logo"
            src={`${import.meta.env.BASE_URL}enemind.jpg`}
            alt="Enemind logo"
          />
          <span>enemind</span>
        </a>

        <button
          className="mobile-menu"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label="Toggle menu"
        >
          {menuOpen ? <X /> : <Menu />}
        </button>

        <nav className={menuOpen ? "nav-links open" : "nav-links"}>
          {[
            ["Discover", "#discover"],
            ["Categories", "#categories"],
            ["Digital Store", "#store"],
            ["Resource Finder", "#resources"],
            ["About", "#about"],
          ].map(([label, href]) => (
            <a
              key={href}
              href={href}
              onClick={() => {
                setMenuOpen(false);
                setAdminView(false);
                setWorkerView(false);
              }}
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="account-area">
          {authLoading ? (
            <span className="account-loading">Checking account...</span>
          ) : user ? (
            <>
              <div className="account-user">
                {user.photoURL ? (
                  <img
                    className="account-avatar"
                    src={user.photoURL}
                    alt={user.displayName || "Account"}
                  />
                ) : (
                  <span className="account-avatar-placeholder">
                    {(user.displayName || user.email || "U")
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                )}

                <span className="account-name">
                  {user.displayName || user.email}
                </span>
              </div>

              <button
                className="account-button"
                onClick={() => {
                  setWorkerView(!workerView);
                  setAdminView(false);
                  setSelectedProduct(null);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                {workerView ? "View Store" : "Campus Workspace"}
              </button>

              {isAdmin && (
                <>
                  <span className="admin-label">Admin</span>

                  <button
                    className="account-button"
                    onClick={() => {
                      setAdminView(!adminView);
                      setWorkerView(false);
                      setSelectedProduct(null);
                      window.scrollTo({
                        top: 0,
                        behavior: "smooth",
                      });
                    }}
                  >
                    {adminView ? "View Store" : "Admin Dashboard"}
                  </button>
                </>
              )}

              <button
                className="account-button"
                onClick={handleSignOut}
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              className="google-signin-button"
              onClick={handleGoogleSignIn}
              disabled={authLoading}
            >
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 38.04 46.98 31.85 46.98 24.55Z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.88.93 7.55 2.56 10.78l7.97-6.19Z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.94-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.9 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.97 6.19C6.51 42.62 14.62 48 24 48Z"
                />
              </svg>
              Sign in with Google
            </button>
          )}
        </div>
      </header>

      {authError && (
        <div className="auth-error" role="alert">
          {authError}
          <button
            onClick={() => setAuthError("")}
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {isAdmin && adminView ? (
        <AdminDashboard user={user} />
      ) : workerView ? (
        <CampusDashboard user={user} />
      ) : (
        <main>
          <section className="hero" id="discover">
            <div className="hero-content">
              <span className="eyebrow">
                <Sparkles size={15} />
                UNIVERSITY KNOWLEDGE • ATTACHMENT • OPPORTUNITY
              </span>

              <h1>
                Learn. Earn.
                <br />
                <span>Live Better.</span>
              </h1>

              <p>
                Discover practical knowledge, useful resources, digital
                opportunities and tools to help you move forward in life.
              </p>

              <div className="hero-actions">
                <a href="#categories" className="primary-button">
                  Explore ENEMIND <ArrowRight size={18} />
                </a>

                <a href="#store" className="secondary-button">
                  Visit Digital Store
                </a>
              </div>

              <div className="hero-note">
                <Users size={18} />
                A connected network for students, lecturers and employers.
              </div>
            </div>

            <div className="hero-visual">
              <div className="visual-card main-visual-card">
                <div className="visual-symbol">
                  <img
                    className="hero-brand-logo"
                    src={`${import.meta.env.BASE_URL}enemind.jpg`}
                    alt="Enemind brain and circuit logo"
                  />
                </div>
                <span>YOUR KNOWLEDGE HUB</span>
                <h3>
                  Discover what
                  <br />
                  you can become.
                </h3>
                <div className="visual-bottom">
                  <span>Learn something new</span>
                  <ArrowRight size={18} />
                </div>
              </div>

              <div className="floating-card floating-one">
                <GraduationCap size={22} />
                <span>Learn</span>
              </div>

              <div className="floating-card floating-two">
                <Wallet size={22} />
                <span>Grow</span>
              </div>
            </div>
          </section>

          <section className="intro-strip">
            <div>
              <strong>One university network.</strong> Knowledge that stays current.
            </div>
            <span>
              Course libraries • Notes • Past papers • Attachments • Reports
            </span>
          </section>

          <section className="categories-section" id="categories">
            <div className="section-heading">
              <span className="eyebrow">EXPLORE ENEMIND</span>
              <h2>What do you want to discover?</h2>
              <p>
                Find information and practical resources for your next step.
              </p>
            </div>

            <div className="search-box">
              <Search size={20} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search jobs, learning, business, technology..."
              />
            </div>

            {loading ? (
              <p className="empty-state">Loading ENEMIND categories...</p>
            ) : (
              <div className="category-grid">
                {filteredCategories.map((category) => {
                  const Icon = category.icon;

                  return (
                    <button
                      className="category-card"
                      key={category.id}
                      onClick={() => {
                        setSelectedCategory(category.name);
                        document
                          .getElementById("store")
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                    >
                      <span className="category-icon">
                        <Icon size={23} />
                      </span>
                      <h3>{category.name}</h3>
                      <p>{category.description}</p>
                      <span className="card-arrow">
                        <ArrowRight size={18} />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {!loading && filteredCategories.length === 0 && (
              <p className="empty-state">No categories found.</p>
            )}
          </section>

          <section className="store-section" id="store">
            <div className="section-heading">
              <span className="eyebrow">ENEMIND DIGITAL STORE</span>
              <h2>Practical resources. Ready to use.</h2>
              <p>
                Explore guides, templates and digital resources to help you
                take action.
              </p>
            </div>

            <div className="store-toolbar">
              <div className="store-search">
                <Search size={18} />
                <input
                  value={productSearch}
                  onChange={(event) =>
                    setProductSearch(event.target.value)
                  }
                  placeholder="Search digital products..."
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(event) =>
                  setSelectedCategory(event.target.value)
                }
              >
                <option value="All">All categories</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.name}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedProduct ? (
              <div className="product-detail">
                <button
                  className="back-button"
                  onClick={() => setSelectedProduct(null)}
                >
                  <ChevronLeft size={18} />
                  Back to store
                </button>

                <div className="product-detail-grid">
                  {selectedProduct.image && (
                    <img
                      src={selectedProduct.image}
                      alt={selectedProduct.title}
                    />
                  )}

                  <div>
                    <span className="eyebrow">
                      {selectedProduct.badge}
                    </span>
                    <h2>{selectedProduct.title}</h2>
                    <p>{selectedProduct.fullDescription}</p>
                    <p className="product-category">
                      {selectedProduct.category}
                    </p>
                    <div className="product-price">
                      {selectedProduct.currency} {selectedProduct.price}
                    </div>

                    <button
                      className="primary-button"
                      onClick={() => orderProduct(selectedProduct)}
                    >
                      <Wallet size={18} />
                      Pay securely with Paystack
                    </button>

                    <p className="share-note">
                      Sharing includes the product image, price and our
                      WhatsApp number ({`+${WHATSAPP_NUMBER}`}).
                    </p>

                    <div className="share-actions">
                      <button
                        className="share-main"
                        onClick={() => handleShare(selectedProduct)}
                      >
                        <Share2 size={17} />
                        Share product
                      </button>
                      <button
                        onClick={() => shareToWhatsApp(selectedProduct)}
                      >
                        <MessageCircle size={17} />
                        Share on WhatsApp
                      </button>
                      <button
                        onClick={() => handleCopyDetails(selectedProduct)}
                      >
                        <Copy size={17} />
                        Copy details
                      </button>
                      <button
                        onClick={() => copyProductLink(selectedProduct)}
                      >
                        <Link2 size={17} />
                        Copy link
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {loading && (
                  <p className="empty-state">Loading ENEMIND products...</p>
                )}

                {error && (
                  <div className="empty-state">
                    <p>{error}</p>
                    <button
                      className="secondary-button"
                      onClick={() => window.location.reload()}
                    >
                      Try again
                    </button>
                  </div>
                )}

                {!loading && !error && (
                  <div className="product-grid">
                    {filteredProducts.map((product) => (
                      <article
                        className="product-card"
                        key={product.databaseId}
                      >
                        <button
                          className="product-image-button"
                          onClick={() => setSelectedProduct(product)}
                          aria-label={`View ${product.title}`}
                        >
                          {product.image ? (
                            <img
                              src={product.image}
                              alt={product.title}
                            />
                          ) : (
                            <div className="product-image-placeholder">
                              <ShoppingBag size={36} />
                            </div>
                          )}
                        </button>

                        <div className="product-info">
                          <span className="product-category">
                            {product.category}
                          </span>
                          <h3>{product.title}</h3>
                          <p>{product.description}</p>

                          <div className="product-card-bottom">
                            <strong>
                              {product.currency} {product.price}
                            </strong>
                            <button
                              onClick={() => setSelectedProduct(product)}
                            >
                              View resource <ArrowRight size={16} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}

                    {filteredProducts.length === 0 && (
                      <p className="empty-state">
                        No published products are available in this category.
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="resource-section" id="resources">
            <div className="resource-icon">
              <Library size={32} />
            </div>
            <div>
              <span className="eyebrow">RESOURCE FINDER</span>
              <h2>Find the right tools for your journey.</h2>
              <p>
                Discover useful websites, applications, courses, books,
                calculators and learning resources in one place.
              </p>
            </div>
            <a href="#categories" className="primary-button">
              Explore resources <ArrowRight size={18} />
            </a>
          </section>

          <section className="about-section" id="about">
            <span className="eyebrow">WHY ENEMIND?</span>
            <h2>A better academic journey starts with reliable information.</h2>
            <p>
              ENEMIND brings useful information and practical resources
              together to help people learn skills, find opportunities, solve
              everyday problems and make better decisions.
            </p>
          </section>
        </main>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <footer className="footer">
        <a className="brand footer-brand" href="#">
          <img
            className="brand-logo footer-logo"
            src={`${import.meta.env.BASE_URL}enemind.jpg`}
            alt="Enemind logo"
          />
          <span>enemind</span>
        </a>
        <p>
          Knowledge and practical resources for a better future.
        </p>
        <span>© {new Date().getFullYear()} ENEMIND</span>
      </footer>
    </div>
  );
}

export default App;
