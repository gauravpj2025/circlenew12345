
import MapView from "./MapView";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import API from "./api";
import { connectSocket } from "./socket";

function Home() {

    const navigate = useNavigate();

    const [locationStatus, setLocationStatus] = useState("Getting location...");
    const [alert, setAlert] = useState(null);
    const [message, setMessage] = useState("");
    const [loading, setLoading] = useState(false);


    // SOCKET.IO CONNECTION AND SOS LISTENER
    useEffect(() => {

        const token = localStorage.getItem("token");

        if (!token) {
            navigate("/");
            return;
        }

        const socket = connectSocket(token);

        socket.on("connect", () => {
            console.log("Socket connected:", socket.id);
        });

        socket.on("receive-sos", (data) => {

            console.log("FULL SOS DATA:", data);

            if (!data || !data.senderLocation) {
                console.log("Sender location unavailable");
                return;
            }

            setAlert(data);

        });

        return () => {
            socket.off("receive-sos");
            socket.disconnect();
        };

    }, [navigate]);


    // AUTOMATIC LOCATION UPDATES
    useEffect(() => {

        const token = localStorage.getItem("token");

        if (!token) return;

        const updateLocation = () => {

            navigator.geolocation.getCurrentPosition(

                async (position) => {

                    try {

                        const latitude = position.coords.latitude;
                        const longitude = position.coords.longitude;

                        await API.put(
                            "/sos/location",
                            {
                                latitude,
                                longitude
                            },
                            {
                                headers: {
                                    Authorization: `Bearer ${token}`
                                }
                            }
                        );

                        setLocationStatus("Location updated successfully");

                        console.log(
                            "Location updated:",
                            latitude,
                            longitude
                        );

                    } catch (error) {

                        setLocationStatus("Location update failed");
                        console.error(error);

                    }

                },

                (error) => {
                    setLocationStatus("Location permission required");
                    console.error("Location error:", error.message);
                },

                {
                    enableHighAccuracy: true,
                    timeout: 10000
                }

            );

        };

        // Update immediately
        updateLocation();

        // Update every 30 seconds
        const interval = setInterval(updateLocation, 30000);

        return () => {
            clearInterval(interval);
        };

    }, []);


    // SEND SOS
    const handleSOS = () => {

        if (!navigator.geolocation) {
            setMessage("Geolocation is not supported");
            return;
        }

        setLoading(true);
        setMessage("Getting your location...");

        navigator.geolocation.getCurrentPosition(

            async (position) => {

                try {

                    const latitude = position.coords.latitude;
                    const longitude = position.coords.longitude;

                    const token = localStorage.getItem("token");

                    const response = await API.post(
                        "/sos/send",
                        {
                            latitude,
                            longitude
                        },
                        {
                            headers: {
                                Authorization: `Bearer ${token}`
                            }
                        }
                    );

                    setMessage(
                        `SOS processed! ${response.data.nearbyUsersCount} nearby users found.`
                    );

                } catch (error) {

                    setMessage(
                        error.response?.data?.message ||
                        "SOS request failed"
                    );

                } finally {
                    setLoading(false);
                }

            },

            (error) => {
                setMessage("Please allow location access.");
                setLoading(false);
            },

            {
                enableHighAccuracy: true,
                timeout: 10000
            }

        );

    };


    // LOGOUT
    const handleLogout = () => {

        localStorage.removeItem("token");
        navigate("/");

    };


    // FRONTEND
    return (

        <div style={{ padding: "30px" }}>

            <h1>Women Safety App</h1>

            <h2>Welcome!</h2>

            <p>Location: {locationStatus}</p>

            <button
                onClick={handleSOS}
                disabled={loading}
                style={{
                    backgroundColor: "red",
                    color: "white",
                    padding: "20px",
                    border: "none",
                    borderRadius: "10px",
                    cursor: "pointer"
                }}
            >
                {loading ? "Processing..." : "SEND SOS"}
            </button>

            <p>{message}</p>


            {/* SOS RECEIVED ALERT */}

            {alert && (

                <div style={{
                    backgroundColor: "#ffe0e0",
                    border: "2px solid red",
                    borderRadius: "12px",
                    padding: "20px",
                    marginTop: "25px"
                }}>

                    <h2 style={{ color: "red" }}>
                        EMERGENCY SOS RECEIVED!
                    </h2>

                    <p>{alert.message}</p>

                    {alert.senderLocation && (

                        <>

                            <p>
                                <strong>Latitude:</strong>{" "}
                                {alert.senderLocation.latitude}
                            </p>

                            <p>
                                <strong>Longitude:</strong>{" "}
                                {alert.senderLocation.longitude}
                            </p>


                            {/* LEAFLET MAP */}

                            <div style={{
                                width: "100%",
                                height: "400px",
                                marginTop: "20px"
                            }}>

                                <MapView
                                    latitude={alert.senderLocation.latitude}
                                    longitude={alert.senderLocation.longitude}
                                />

                            </div>


                            {/* GOOGLE MAPS LINK */}

                            <button
                                onClick={() => {

                                    const { latitude, longitude } =
                                        alert.senderLocation;

                                    window.open(
                                        `https://www.google.com/maps?q=${latitude},${longitude}`,
                                        "_blank"
                                    );

                                }}
                            >
                                Open Location in Google Maps
                            </button>

                        </>

                    )}

                </div>

            )}


            <button onClick={handleLogout}>
                Logout
            </button>

        </div>

    );

}

export default Home;
