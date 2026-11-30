
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { connectSocket } from "./socket";

function Home() {

    const navigate = useNavigate();

    const [alert, setAlert] = useState("");

    useEffect(() => {

        const token = localStorage.getItem("token");

        if (!token) {
            navigate("/");
            return;
        }

        // CONNECT TO SOCKET.IO
        const socket = connectSocket(token);

        socket.on("connect", () => {
            console.log("Socket connected:", socket.id);
        });

        // LISTEN FOR SOS ALERTS
        socket.on("receive-sos", (data) => {
            console.log("SOS received:", data);

            setAlert(data.message);
        });

        return () => {
            socket.disconnect();
        };

    }, [navigate]);

    const handleLogout = () => {

        localStorage.removeItem("token");

        navigate("/");

    };

    return (
        <div>

            <h1>Women Safety App</h1>

            <h2>Welcome!</h2>

            {alert && (
                <div>
                    <h2>SOS ALERT!</h2>
                    <p>{alert}</p>
                </div>
            )}

            <button onClick={handleLogout}>
                Logout
            </button>

        </div>
    );
}

export default Home;
