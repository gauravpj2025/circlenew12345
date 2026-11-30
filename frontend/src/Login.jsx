
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import API from "./api";
import { connectSocket } from "./socket";

function Login() {

    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [message, setMessage] = useState("");

    const handleLogin = async (e) => {
        e.preventDefault();

        try {
            // LOGIN REQUEST
            const response = await API.post("/auth/login", {
                email,
                password
            });

            // GET JWT TOKEN
            const token = response.data.token;

            // SAVE TOKEN
            localStorage.setItem("token", token);

            // NAVIGATE TO HOME
            navigate("/home");

        } catch (error) {
    console.log("LOGIN ERROR:", error);
    console.log("SERVER RESPONSE:", error.response);

    setMessage(
        error.response?.data?.message ||
        error.message ||
        "Login failed"
    );
}
    };

    return (
        <div>

            <h1>Login</h1>

            <form onSubmit={handleLogin}>

                <input
                    type="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                />

                <br /><br />

                <input
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                />

                <br /><br />

                <button type="submit">
                    Login
                </button>

            </form>

            <p>{message}</p>

            <p>
                Don't have an account?
                <Link to="/register"> Register</Link>
            </p>

        </div>
    );
}

export default Login;
